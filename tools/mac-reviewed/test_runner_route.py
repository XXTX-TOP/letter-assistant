import unittest
from runner_route import pick

def r(name='letter-mac-arm64',status='online',busy=False,labels=None):
    return {'name':name,'status':status,'busy':busy,'labels':labels if labels is not None else ['self-hosted','macOS','ARM64','letter-mac-pool-check']}

class Tests(unittest.TestCase):
    def p(self, rows, pool='check', arch='arm64', reviewed=True, ok=True): return pick(rows,pool,arch,reviewed,ok)
    def test_idle(self): self.assertEqual(self.p([r()])['route'],'self_hosted')
    def test_busy_stays_local(self): self.assertEqual(self.p([r(busy=True)])['reason'],'matching_runners_busy_queue_locally')
    def test_offline_fallback(self): self.assertEqual(self.p([r(status='offline')])['runs_on'],['macos-26'])
    def test_no_runner_fallback(self): self.assertEqual(self.p([])['reason'],'no_matching_online_runner')
    def test_unknown_not_fake_offline(self): self.assertEqual(self.p([],ok=False)['route'],'hold')
    def test_unreviewed_hosted(self): self.assertEqual(self.p([r()],reviewed=False)['route'],'hosted')
    def test_intel(self): self.assertEqual(self.p([r()],arch='x86_64')['runs_on'],['macos-15-intel'])
    def test_wrong_pool(self): self.assertEqual(self.p([r()],pool='build')['route'],'hosted')
    def test_build(self): self.assertEqual(self.p([r('letter-mac-arm64-compile-10',labels=['self-hosted','macOS','ARM64','letter-mac-pool-build'])],pool='build')['route'],'self_hosted')
    def test_wrong_arch(self): self.assertEqual(self.p([r(labels=['self-hosted','macOS','X64','letter-mac-pool-check'])])['route'],'hosted')
    def test_spoofed_runner_name(self): self.assertEqual(self.p([r('other-machine')])['route'],'hosted')
    def test_wrong_labels(self): self.assertEqual(self.p([r(labels=['letter-mac-pool-check'])])['route'],'hosted')
    def test_rest_label_objects(self): self.assertEqual(self.p([r(labels=[{'name':k} for k in ['self-hosted','macOS','ARM64','letter-mac-pool-check']])])['route'],'self_hosted')
    def test_mixed_busy(self): self.assertEqual(self.p([r(busy=True),r('letter-mac-arm64-compile-2')])['idle'],1)
    def test_duplicate(self): self.assertEqual(self.p([r(),r()])['route'],'hold')
    def test_bad_status(self): self.assertEqual(self.p([r(status='unknown')])['route'],'hold')
    def test_bad_busy(self): self.assertEqual(self.p([r(busy='false')])['route'],'hold')
    def test_unreviewed_never_local_on_unknown(self): self.assertEqual(self.p([],reviewed=False,ok=False)['route'],'hosted')
    def test_bad_input(self): self.assertRaises(ValueError,self.p,[],'not-a-pool')

if __name__=='__main__': unittest.main()
