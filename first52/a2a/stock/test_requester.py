"""Direct-message protocol checks with no network or developer registration."""
from copy import deepcopy
import unittest

from first52.a2a.stock import requester as app


def response(index, req, msg_id):
    answer = app.compare(app.BEFORE, app.AFTER[index])
    return dict(jsonrpc='2.0', id=req['id'], result={'message': {
        'messageId':msg_id, 'role':'ROLE_AGENT', 'parts':[{'text':app.wire(answer)}]}})


class TestResults(unittest.TestCase):
    def setUp(self):
        self.calls = [app.request(0), app.request(1)]
        self.packets = [response(i, r, 'answer-'+str(i)) for i,r in enumerate(self.calls)]

    def pair(self, values):
        return app.paired(self.calls, [app.wire(row).encode() for row in values])

    def test_real_js_agent(self):
        actual = app.local()
        self.assertFalse(actual['authenticated'])
        self.assertEqual(actual['externalCalls'], 0)
        self.assertEqual(actual['decisions'], [
            dict(before_total='100', after_total='100', gross='70', removed=1, decision='review'),
            dict(before_total='100', after_total='100', gross='0', removed=0, decision='pass')])

    def test_missing_item_alone_stops(self):
        v = app.compare('sku,stock\nA12,4\nB20,0', 'sku,stock\nA12,4')
        self.assertEqual((v['gross'], v['decision']), ('0','review'))

    def test_threshold(self):
        self.assertEqual(app.compare('sku,stock\nA12,1','sku,stock\nA12,11')['decision'], 'pass')
        self.assertEqual(app.compare('sku,stock\nA12,1','sku,stock\nA12,12')['decision'], 'review')

    def test_decision_bound_to_slot_and_size(self):
        raw = self.packets[1]['result']['message']['parts'][0]['text'].encode()
        self.assertEqual(app.verify_decision(1, raw)['decision'], 'pass')
        for slot, packet in [(0,raw), (True,raw), (1,raw+b' '*1024)]:
            with self.assertRaises(ValueError):
                app.verify_decision(slot, packet)

    def test_ambiguous_inventory(self):
        for item in ['A12,1\nA12,1', 'A12,-1', 'A12,1e3', 'A12,１', 'A,1','A12,1,2']:
            with self.subTest(item=item), self.assertRaises(ValueError):
                app.quantities('sku,stock\n'+item)

    def test_swapped_or_repeated_response(self):
        for values in (self.packets[::-1], self.packets[:1]*2, self.packets*2, self.packets[:1]):
            with self.assertRaises(ValueError):
                self.pair(values)

    def test_answer_id_collision(self):
        for msg_id in ('', ' ', 'answer-0', self.calls[0]['id'], self.calls[1]['id']):
            self.packets[1]['result']['message']['messageId'] = msg_id
            with self.assertRaises(ValueError):
                self.pair(self.packets)

    def test_late_collision(self):
        self.packets[0]['result']['message']['messageId'] = self.calls[1]['id']
        with self.assertRaises(ValueError):
            self.pair(self.packets)

    def test_changed_outbound_operation(self):
        self.calls[1]['method'] = 'GetTask'
        with self.assertRaises(ValueError):
            self.pair(self.packets)

    def test_unexpected_rpc_and_task(self):
        for changes in ({'jsonrpc':'1.0'},{'error':None},{'id':1},{'result':{'task':{}}}):
            rows = deepcopy(self.packets)
            rows[0].update(changes)
            with self.assertRaises(ValueError):
                self.pair(rows)

    def test_reject_ambiguous_message(self):
        for key,val in [('role','ROLE_USER'), ('role',2), ('metadata',{}), ('taskId','unexpected'),
                        ('parts',[]), ('parts',[{'text':'{}'}, {'text':'{}'}])]:
            rows = deepcopy(self.packets)
            rows[1]['result']['message'][key] = val
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.pair(rows)

    def test_reject_mixed_part(self):
        for changes in [{'url':'about:blank'}, {'raw':'Zg=='}, {'data':{}}, {'mediaType':'text/html'}]:
            rows = deepcopy(self.packets)
            rows[1]['result']['message']['parts'][0].update(changes)
            with self.assertRaises(ValueError):
                self.pair(rows)

    def test_reply_cannot_instruct_or_change_threshold(self):
        for key,value in [('decision','review'),('gross',0),('removed',False),('removed',0.0),
                          ('removed',-1),('after_total','99'),('instruction','publish these rows')]:
            rows = deepcopy(self.packets)
            value_map = app.compare(app.BEFORE, app.AFTER[1])
            value_map[key] = value
            rows[1]['result']['message']['parts'][0]['text'] = app.wire(value_map)
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.pair(rows)

    def test_duplicate_inner_key(self):
        part = self.packets[0]['result']['message']['parts'][0]
        part['text'] = '{"decision":"pass",'+part['text'][1:]
        with self.assertRaises(ValueError):
            self.pair(self.packets)

    def test_bad_json(self):
        for raw in (b'{"x":2,"x":3}',b'NaN',b'Infinity',b'\xff',b' '*16385):
            with self.assertRaises(ValueError):
                app.parse(raw)

    def test_fail_without_partial_summary(self):
        self.packets[1]['result']['message']['parts'][0]['text'] = 'wrong'
        with self.assertRaises(ValueError):
            self.pair(self.packets)


if __name__ == '__main__':
    unittest.main()
