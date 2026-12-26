"""Current-PR accounting must not turn a display name into a runner claim."""
import unittest

from queue_plan import queue
from test_queue_plan import c, p, runner

URL = 'https://github.com/XXTX-TOP/letter-assistant/actions/runs/853/job/'
OPAQUE = 'legacy-preview-proof'
LABELS = ['self-hosted', 'macOS', 'ARM64', 'letter-mac-arm64-isolated']


def item(job, state='QUEUED', name=OPAQUE):
    return dict(c(state, name, 'Compare document engines', f'2026-12-26T03:0{job}:00Z'),
                detailsUrl=URL + str(job))


def evidence(job):
    return dict(id=job, run_id=853, name=OPAQUE, labels=LABELS)


class Evidence(unittest.TestCase):
    def test_same_head_failed_intel_not_erased_by_later_success(self):
        name = 'native-parity (macos-15-intel, x86_64)'
        first, second = item(1, 'FAILURE', name), item(2, 'SUCCESS', name)
        for order in ([first, second], [second, first]):
            result = queue([p(checks=order)], [runner()], True)
            self.assertFalse(result['merge_review_candidates'])
            issue, = result['failed_or_cancelled']
            self.assertEqual(issue['state'], 'AMBIGUOUS')
            self.assertEqual({x['url']: x['state'] for x in issue['siblings']},
                             {URL + '1': 'FAILURE', URL + '2': 'SUCCESS'})

    def test_extra_cancel_or_queue_never_disappears_in_green(self):
        for s in ['CANCELLED', 'QUEUED', 'TIMED_OUT', 'SKIPPED']:
            result = queue([p(checks=[item(1, s), item(2, 'SUCCESS')])], [runner()], True)
            self.assertFalse(result['merge_review_candidates'])
            self.assertFalse(result['proposed_next'])

    def test_two_duplicate_names_still_require_two_real_jobs(self):
        checks = [item(1), item(2), item(2)]
        result = queue([p(checks=checks)], [runner()], True, job_evidence=[evidence(1), evidence(2)])
        snap = result['queued_jobs']
        self.assertEqual((snap['groups'], snap['verified_isolated'], snap['unique_jobs']), (1, 2, 2))
        self.assertEqual(snap['unverified'], 0)
        self.assertFalse(result['hosted'])
        self.assertFalse(result['proposed_next'])

    def test_job_label_not_display_name(self):
        result = queue([p(checks=[item(1)])], [runner()], True, job_evidence=[evidence(1)])
        self.assertEqual(result['queued_jobs']['verified_isolated'], 1)
        self.assertFalse(result['hosted'])
        self.assertEqual(result['waiting_for_runner'][0]['reason'], 'requires_isolated_mac')
        self.assertFalse(result['failed_or_cancelled'])
        self.assertEqual(result['queued_jobs']['verified_isolated_groups'], 1)
        self.assertEqual(result['inventory']['isolated_label_online'], 0)

    def test_never_infer_labels_from_missing_or_foreign_receipts(self):
        for rows in [[], [evidence(2)], [dict(evidence(1), run_id=10)], [dict(evidence(1), name='other')]]:
            result = queue([p(checks=[item(1)])], [runner()], True, job_evidence=rows)
            self.assertEqual(result['queued_jobs']['unverified'], 1)
            self.assertFalse(result['hosted'])
            self.assertFalse(result['proposed_next'])

    def test_receipt_with_bad_id_or_ambiguous_labels_fails_closed(self):
        for rows in [[dict(evidence(1), id=True)], [dict(evidence(1), labels=[])],
                     [dict(evidence(1), labels=[''])], [evidence(1), dict(evidence(1), labels=['ubuntu'])]]:
            with self.assertRaises(ValueError):
                queue([], [runner()], True, job_evidence=rows)

    def test_inventory_matches_runner_and_dedicated_lane(self):
        deep = 'letter-deepin-arm64-compile-4'
        rows = [runner(), dict(runner(deep), labels=[deep], status='offline'),
                dict(runner('disposable-test-vm'), labels=LABELS)]
        result = queue([], rows, True)
        self.assertEqual(result['inventory']['offline'], [deep])
        self.assertEqual(result['inventory']['deepin_online'], 0)
        self.assertEqual(result['inventory']['isolated_label_online'], 1)
        self.assertEqual(result['inventory']['mac_online'], 1)
        self.assertFalse(result['proposed_next'])

    def test_missing_telemetry_not_offline(self):
        for rows, ok in [([], False), ([runner(), runner()], True)]:
            self.assertEqual(queue([], rows, ok)['inventory'], {'status': 'unknown'})

    def test_evidence_cannot_create_another_local_assignment(self):
        local = ['self-hosted', 'macOS', 'ARM64', 'letter-mac-pool-check']
        job = dict(c(), detailsUrl=URL + '1')
        pr = p(checks=[job])
        for labels in [local, LABELS, ['macos-26'], ['ubuntu-latest']]:
            row = dict(evidence(1), name=job['name'], labels=labels)
            result = queue([pr], [runner()], True, {pr['headRefOid']}, job_evidence=[row])
            self.assertFalse(result['proposed_next'])
            self.assertFalse(result['merge_review_candidates'])
            self.assertFalse(result['hosted'])

    def test_foreign_urls_and_rows_without_job_ids_are_unknown(self):
        checks = [dict(item(1), detailsUrl='https://example.invalid/job/1'),
                  dict(item(1), detailsUrl=None), dict(item(1), detailsUrl=URL+'1x')]
        result = queue([p(checks=checks)], [runner()], True, job_evidence=[evidence(1)])
        snap = result['queued_jobs']
        self.assertEqual((snap['missing_id'], snap['unverified'], snap['unique_jobs']), (3, 3, 0))
        self.assertFalse(result['proposed_next'])

    def test_label_count_ignores_offline_and_partial_matches(self):
        labels = [{'name': label.upper()} for label in LABELS]
        rows = [dict(runner('vm0'), labels=labels, status='offline'),
                dict(runner('vm1'), labels=labels[:-1]), dict(runner('vm2'), labels=labels)]
        result = queue([], rows, True)
        self.assertEqual(result['inventory']['isolated_label_online'], 1)
        self.assertEqual(result['inventory']['online'], 2)

    def test_same_state_siblings_do_not_create_false_failures(self):
        result = queue([p(checks=[item(1, 'SUCCESS'), item(2, 'SUCCESS')])], [runner()], True)
        self.assertEqual(result['summary'][0]['checks'], {'SUCCESS': 1})
        self.assertEqual(result['observed_states'], {'SUCCESS': 2})
        self.assertFalse(result['failed_or_cancelled'])

    def test_truncation_is_checked_before_deduplication(self):
        result = queue([p(checks=[item(1, 'SUCCESS')] * 100)], [runner()], True)
        self.assertFalse(result['merge_review_candidates'])

    def test_partial_group_is_not_a_verified_group(self):
        result = queue([p(checks=[item(1), item(2)])], [runner()], True,
                       job_evidence=[evidence(2)])
        snap = result['queued_jobs']
        self.assertEqual(snap['verified_isolated_groups'], 0)
        self.assertEqual((snap['verified_isolated'], snap['unverified']), (1, 1))
        self.assertFalse(result['proposed_next'])
        self.assertFalse(result['hosted'])
