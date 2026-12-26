"""Check synthetic access boundaries on the fixed public trial service."""
import argparse
import asyncio
import secrets
import httpx
from sdk import BASE, check, safe_request


async def run():
    async with httpx.AsyncClient(timeout=25, follow_redirects=False) as h:
        root = BASE+"/v1/trial"
        api = BASE+"/rest/tasks"
        check((await h.get(api)).status_code == 401)
        a, b = [{"Authorization": "Bearer "+secrets.token_hex(32), "A2A-Version": "1.0"}
                for _ in range(2)]
        registered = []
        try:
            for headers in (a, b):
                check((await h.post(root, headers=headers)).status_code == 201)
                registered.append(headers)
            check((await h.post(root, headers=a)).status_code == 409)
            body = {"message": {"role": "ROLE_USER", "messageId": "local-test",
                                "parts": [{"text": "synthetic"}]}}
            send = BASE+"/rest/message:send"
            replies = await asyncio.gather(*[h.post(send, headers=a, json=body) for _ in range(2)])
            task = replies[0].raise_for_status().json()["task"]
            check(task == replies[1].raise_for_status().json()["task"])
            print("Concurrent retry resolved to one task")
            path = api+"/"+task["id"]
            check((await h.get(path, headers=b)).status_code == 404)
            check((await h.post(path+":cancel", headers=b)).status_code == 404)
            check((await h.get(api, headers=b)).json()["totalSize"] == 0)
            check((await h.post(path+"/pushNotificationConfigs", headers=a,
                                json={"url": "https://invalid.example/"})).status_code == 400)
            check((await h.get(path, headers={**a, "A2A-Version": "2.0"})).status_code == 400)
            body["message"]["parts"][0]["text"] = "different"
            check((await h.post(send, headers=a, json=body)).status_code == 400)
            check((await h.get(api, headers=a)).json()["totalSize"] == 1)
            print("Cross-trial read, cancellation, callback substitution, protocol downgrade and changed retry refused")
        finally:
            for headers in registered:
                h.headers.update(headers)
                end = await safe_request(h, "DELETE", root)
                check(end.status_code in (200,401))
                check((await safe_request(h, "GET", api)).status_code == 401)
            print("Confirmed inaccessible after closure", len(registered))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--live", required=True, action="store_true")
    cli.parse_args()
    asyncio.run(run())
