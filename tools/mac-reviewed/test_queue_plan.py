import unittest
from queue_plan import queue

def runner(name='letter-mac-arm64', busy=False):
    return {'name': name, 'status': 'online', 'busy': busy, 'labels': ['self-hosted', 'macOS', 'ARM64', 'letter-mac-pool-check']}

def c(s='QUEUED', name='native (macos-26, arm64)', flow='macOS native language review proof', start='2026-12-26T03:00:00Z'):
    return {'status': s, 'name': name, 'workflowName': flow, 'startedAt': start}

def p(n=105, checks=None, draft=False, cross=False, base='main', head=None):
    return {'number': n, 'isDraft': draft, 'isCrossRepository': cross, 'headRefName': 'branch-' + str(n), 'author': {'login': 'XXTX-TOP'}, 'headRefOid': head or f'{n:040x}', 'baseRefName': base, 'mergeable': 'MERGEABLE', 'mergeStateStatus': 'CLEAN', 'statusCheckRollup': checks if checks is not None else [c()]}

class Tests(unittest.TestCase):

    def q(self, ps=None, rs=None, ok=True, reviewed=frozenset(), existing=frozenset(), optional=frozenset()):
        return queue(ps if ps is not None else [p()], rs if rs is not None else [runner()], ok, reviewed, existing, optional)

    def test_unreviewed_hold(self):
        self.assertEqual(self.q()['proposed_next'][0]['route'], 'review_required')

    def test_reviewed_local(self):
        self.assertEqual(self.q(reviewed={p()['headRefOid']})['proposed_next'][0]['route'], 'self_hosted')

    def test_busy_no_slot(self):
        self.assertEqual(self.q(rs=[runner(busy=True)])['proposed_next'], [])

    def test_cross_never_trusted(self):
        self.assertEqual(self.q(ps=[p(cross=True)], reviewed={p()['headRefOid']})['proposed_next'][0]['route'], 'review_required')

    def test_intel_not_local_queue(self):
        self.assertEqual(self.q(ps=[p(checks=[c(name='native(macos-15-intel, x86_64)')])])['backlog'], [])

    def test_skip_not_auto_ready(self):
        self.assertEqual(self.q(ps=[p(checks=[c('SUCCESS'), c('SKIPPED', name='unknown')])])['merge_review_candidates'], [])

    def test_known_optional_ready_for_review(self):
        self.assertEqual(len(self.q(ps=[p(checks=[c('SUCCESS'), c('SKIPPED', name='known')])], optional={('macOS native language review proof', 'known')})['merge_review_candidates']), 1)

    def test_draft_never_ready(self):
        self.assertEqual(self.q(ps=[p(checks=[c('SUCCESS')], draft=True)])['merge_review_candidates'], [])

    def test_cancel_requires_diagnostic(self):
        self.assertEqual(self.q(ps=[p(checks=[c('CANCELLED')])])['failed_or_cancelled'][0]['state'], 'CANCELLED')

    def test_running_not_duplicate(self):
        self.assertEqual(self.q(ps=[p(checks=[c('IN_PROGRESS')])])['backlog'], [])

    def test_new_latest_wins(self):
        self.assertEqual(self.q(ps=[p(checks=[c('QUEUED'), c('SUCCESS', start='2026-12-26T03:05:00Z')])])['backlog'], [])

    def test_existing_key_dedup(self):
        x = self.q()['backlog'][0]['key']
        self.assertEqual(self.q(existing={x})['backlog'], [])

    def test_dependency_not_ready(self):
        self.assertEqual(self.q(ps=[p(112, [c('SUCCESS')], base='branch-105'), p(105, [c('QUEUED')])])['merge_review_candidates'], [])

    def test_two_slots(self):
        self.assertEqual(len(self.q(ps=[p(105), p(112), p(39)], rs=[runner(), runner('letter-mac-arm64-compile-2')])['proposed_next']), 2)

    def test_unknown_no_slots(self):
        self.assertEqual(self.q(ok=False)['proposed_next'], [])

    def test_review_decision_blocks(self):
        self.assertFalse(self.q(ps=[dict(p(checks=[c('SUCCESS')]), reviewDecision='CHANGES_REQUESTED')])['merge_review_candidates'])

    def test_unknown_owner(self):
        item = dict(p(), author={'login': 'another-account'})
        self.assertEqual(self.q(ps=[item], reviewed={item['headRefOid']})['proposed_next'][0]['route'], 'review_required')

    def test_shared_revision_dedup(self):
        h = p()['headRefOid']
        rows = self.q(ps=[p(1, head=h), p(2, head=h)], rs=[runner(), runner('letter-mac-arm64-compile-2')], reviewed={h})
        self.assertEqual(len(rows['proposed_next']), 1)
        self.assertEqual(rows['proposed_next'][0]['route'], 'review_required')

    def test_equal_start_does_not_erase_failure(self):
        rows = self.q(ps=[p(checks=[c('FAILURE'), c('SUCCESS')])])
        self.assertFalse(rows['merge_review_candidates'])
        self.assertEqual(rows['failed_or_cancelled'][0]['state'], 'AMBIGUOUS')

    def test_no_unapproved_profiles(self):
        ps = [p(checks=[c(flow=n)]) for n in ('Release', 'macOS protected Spotlight proof', 'macOS Swift object cache')]
        self.assertFalse(self.q(ps=ps, reviewed={p()['headRefOid']})['proposed_next'])

    def test_required_active_work_preserved(self):
        self.assertFalse(self.q(ps=[p(checks=[c('IN_PROGRESS'), c('SUCCESS', start='2026-12-26T03:05:00Z')])])['merge_review_candidates'])
if __name__ == '__main__':
    unittest.main()
