"""Run two isolated public A2A trials. No credentials are read or written."""
import argparse
import asyncio
import hashlib
import secrets
from uuid import uuid4

import httpx
from a2a.client import A2ACardResolver
from a2a.client.transports.jsonrpc import JsonRpcTransport
from a2a.client.transports.rest import RestTransport
from a2a.types import a2a_pb2 as pb

BASE = "https://agent-link-tasks.agentlink-lab.workers.dev"


def check(condition):
    if not condition:
        raise ValueError("Unverified A2A response")


def request(text, deferred=False):
    return pb.SendMessageRequest(
        message=pb.Message(role=pb.ROLE_USER, message_id=str(uuid4()), context_id=str(uuid4()),
                           parts=[pb.Part(text=text)]),
        configuration=pb.SendMessageConfiguration(return_immediately=deferred))


async def safe_request(http, method, path):
    # No replay of model requests, subscriptions, configuration or task writes.
    check(method in ("GET", "DELETE"))
    for attempt in range(3):
        try:
            r = await http.request(method, path)
            if r.status_code < 500 or attempt == 2:
                return r
        except httpx.TransportError:
            if attempt == 2:
                raise
        await asyncio.sleep(attempt + 1)


async def trial(http, sdk, callback):
    text = 'Agent Link 4.3 · ' + str(uuid4())
    expected = hashlib.sha256(text.encode()).hexdigest()
    card = await sdk.get_extended_agent_card(pb.GetExtendedAgentCardRequest())
    check(card.skills[0].examples and card.capabilities.push_notifications)
    original = request(text)
    a = (await sdk.send_message(original)).task
    check(a.status.state == pb.TASK_STATE_COMPLETED and a.artifacts[0].parts[0].text == expected)
    check((await sdk.send_message(original)).task.id == a.id)
    check((await sdk.get_task(pb.GetTaskRequest(id=a.id))).id == a.id)
    print('  extended card, message, retry, task read OK', flush=True)
    frames = [item async for item in sdk.send_message_streaming(request(text))]
    check(len(frames) == 3 and frames[0].task.status.state == pb.TASK_STATE_SUBMITTED)
    check(frames[1].artifact_update.artifact.parts[0].text == expected)
    check(frames[2].status_update.status.state == pb.TASK_STATE_COMPLETED)
    page = await sdk.list_tasks(pb.ListTasksRequest(page_size=1))
    check(page.total_size == 2 and page.next_page_token and not page.tasks[0].artifacts)
    tail = await sdk.list_tasks(pb.ListTasksRequest(page_size=1, page_token=page.next_page_token))
    check(not tail.next_page_token and page.tasks[0].id != tail.tasks[0].id)
    print('  task stream, artifacts, pagination OK', flush=True)
    pending = (await sdk.send_message(request(text, True))).task
    check(pending.status.state == pb.TASK_STATE_SUBMITTED)
    t = pending.id
    created = await sdk.create_task_push_notification_config(
        pb.TaskPushNotificationConfig(task_id=t, url=callback))
    cfg = dict(task_id=t, id=created.id)
    found = await sdk.get_task_push_notification_config(pb.GetTaskPushNotificationConfigRequest(**cfg))
    listed = await sdk.list_task_push_notification_configs(pb.ListTaskPushNotificationConfigsRequest(task_id=t))
    check(found.url == callback and listed.configs[0].id == created.id)
    print('  create, get and list notification config OK', flush=True)
    stream = sdk.subscribe(pb.SubscribeToTaskRequest(id=t))
    check((await anext(stream)).task.id == t)
    stopped = await sdk.cancel_task(pb.CancelTaskRequest(id=t))
    check(stopped.status.state == pb.TASK_STATE_CANCELED)
    updates = [u async for u in stream]
    check(len(updates) == 1 and updates[0].status_update.status.state == pb.TASK_STATE_CANCELED)
    pushed = (await safe_request(http, "GET", callback)).raise_for_status().json()["items"]
    check(len(pushed) == 1 and pushed[0]["task"]["id"] == t
          and pushed[0]["task"]["status"]["state"] == "TASK_STATE_CANCELED")
    await sdk.delete_task_push_notification_config(pb.DeleteTaskPushNotificationConfigRequest(**cfg))
    check(not (await sdk.list_task_push_notification_configs(
        pb.ListTaskPushNotificationConfigsRequest(task_id=t))).configs)
    print('  subscribe, cancel, push to trial inbox, delete config OK', flush=True)


async def main():
    async with httpx.AsyncClient(timeout=35, follow_redirects=False) as http:
        card = await A2ACardResolver(http, BASE).get_agent_card()
        for binding, path, transport in (("JSONRPC", "/rpc", JsonRpcTransport), ("HTTP+JSON", "/rest", RestTransport)):
            print(binding, flush=True)
            check(any(i.protocol_binding == binding and i.protocol_version == '1.0' and
                      i.url == BASE+path for i in card.supported_interfaces))
            http.headers.update({"Authorization": "Bearer "+secrets.token_hex(32), "A2A-Version": "1.0"})
            response = await http.post(BASE+'/v1/trial')
            check(response.status_code == 201)
            try:
                callback = response.json()["callback"]
                check(callback == BASE+'/v1/trial/notifications')
                await trial(http, transport(http, card, BASE+path, is_shared_httpx=True), callback)
            finally:
                end = await safe_request(http, "DELETE", BASE+"/v1/trial")
                check(end.status_code == 401 or end.raise_for_status().json()["closed"])
                check((await safe_request(http, "GET", BASE+"/rest/tasks")).status_code == 401)
                print('  closed', flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", required=True, action="store_true")
    parser.parse_args()
    asyncio.run(main())
