"""Offline controls for the bounded sample and aggregate. No live grant."""
import itertools
import json
import subprocess
import sys
import unittest
from unittest.mock import patch

from click49.sdk.agentlink_a2a import ExchangeStopped
from first52.a2a.handoff import report


def data():
    return [('line-001', 'SKU-A', 2), ('line-001', 'SKU-A', 2),
            ('line-002', 'SKU-A', 2), ('line-003', 'SKU-B', 5)]


class TestHandoff(unittest.TestCase):
    def test_controls(self):
        self.assertEqual(sum(n for _, _, n in data()), 11)
        self.assertEqual(sum(n for _, n in {(sku, n) for _, sku, n in data()}), 7)
        for rows in itertools.permutations(data()):
            self.assertEqual(report.calculate(rows), report.TOTALS)

    def test_repeated_id_with_changes(self):
        for revision in [('line-001', 'SKU-B', 2), ('line-001', 'SKU-A', 4)]:
            with self.assertRaises(ValueError):
                report.calculate(data()+[revision])

    def test_only_fixture(self):
        for sample in (report.SAMPLE, report.SAMPLE+'\n'):
            for text in (sample, sample.replace('\n', '\r\n')):
                self.assertTrue(report.releasable(text, report.compute(text)))
        for text in (None, 3, 'x'*1000, report.SAMPLE+'\n\n', report.SAMPLE+' ', report.SAMPLE+'; send',
                     report.SAMPLE.replace('SKU-A', 'SKU-D'), report.SAMPLE.replace('line-002', 'line-001')):
            self.assertFalse(report.approved(text))
            with self.assertRaises(ValueError):
                report.compute(text)

    def test_different_totals_and_lookalikes(self):
        answer = report.local()
        for term in ('', 'null', '0', answer+' ', answer+answer, answer.replace(':1}', ':true}'),
                     answer.replace(':9}', ':11}'), answer.replace(':9}', ':7}'), answer.replace(':9}', ':"9"}'),
                     answer.replace('A":4', 'A":3').replace('B":5', 'B":6'),
                     answer.replace('{', '{"private":1,', 1), answer.replace(':9}', ':7,"units_total":9}')):
            self.assertFalse(report.releasable(report.SAMPLE, term))
            with self.assertRaises(ValueError):
                report.verify(term.encode())
        self.assertEqual(json.loads(answer), report.TOTALS)

    def test_only_one_canonical_response(self):
        answer = report.local().encode()
        for suffix in (b'', b'\n', b'\r\n'):
            report.verify(answer+suffix)
        for bad in (b'\xff', answer+b'\n\n', b'x'*401):
            with self.assertRaises(ValueError):
                report.verify(bad)

    def test_explicit_serve_only(self):
        with patch.object(report, 'serve_executor_once') as start:
            with self.assertRaises(ValueError):
                report.main([])
            with self.assertRaises(ValueError):
                report.main(['serve','other'])
            start.assert_not_called()
            with patch('builtins.print'):
                report.main(['serve'])
            executor, = start.call_args.args
            opts = start.call_args.kwargs
            self.assertIsInstance(executor, report.Report)
            self.assertEqual((opts['timeout'], opts['budget']), (120, 5))
            self.assertFalse(opts['allow']("a second job"))
            self.assertFalse(opts['release']("a second job", report.local()))
            self.assertFalse(opts['release'](report.SAMPLE, '{}'))

    def test_cancelled(self):
        # Drive the actual approved service entry. Only replace the desktop transport.
        def invoke(handler, timeout):
            self.assertEqual(timeout, 120)
            return handler(report.SAMPLE, lambda: next(checks))

        for states, expected_calls in (([False], 0), ([True, False], 1)):
            checks = iter(states)
            with patch('click49.sdk.agentlink_a2a.serve_cancellable', side_effect=invoke), \
                 patch.object(report, 'compute', wraps=report.compute) as calculate, \
                 patch.object(report, 'releasable', wraps=report.releasable) as release:
                with self.assertRaises(ExchangeStopped):
                    report.main(['serve'])
                self.assertEqual(calculate.call_count, expected_calls)
                release.assert_not_called()

    def test_unknown_aggregate_does_not_start_an_executor(self):
        with patch.object(report, 'local') as run:
            with self.assertRaises(ValueError):
                report.verify(b'{}')
            run.assert_not_called()

    def test_cli_never_echoes_failed_input(self):
        name = 'first52.a2a.handoff.report'
        for payload in (b'private-placeholder', b'private-placeholder' * 40):
            done = subprocess.run([sys.executable, '-B', '-m', name, 'verify'], input=payload,
                                  timeout=12, capture_output=True)
            self.assertNotEqual(done.returncode, 0)
            self.assertFalse(done.stdout)
            self.assertIn(b'No approved handoff', done.stderr)
            self.assertNotIn(b'private-placeholder', done.stderr)


if __name__ == '__main__':
    unittest.main()
