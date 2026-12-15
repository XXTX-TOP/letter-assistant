// Store-only personal directory adapter. The caller supplies LA-05's
// personalDrive and a controller factory bound to the returned library.
// No global registration, implicit login, timers, preferences or ledger fallback.
function storePersonalSession({host, drive, controllerFor, filing, from64, timeout = 8000}) {
  const space = 'personal/v1';
  const validScope = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const validLease = value => typeof value === 'string' && /^[a-z0-9-]{16,80}$/i.test(value);
  const terminal = ['account','scope','disconnected','authority'];
  const channel = host.webkit?.messageHandlers?.personalVault;
  const ready = !!channel && typeof channel.postMessage === 'function';
  let current = null, closed = false, epoch = 0, busy = false;

  function stopLocal(entry, reason) {
    if (!entry || entry.stopped) return;
    entry.stopped = true;
    try { entry.controller?.stop(reason); } catch {}
    finally { entry.remote?.cancel(); }
  }
  function retire(reason) {
    epoch++;
    const previous = current;
    current = null;
    stopLocal(previous, reason);
  }
  function accountChanged() { retire('account'); }
  const stale = () => ({error:'disconnected'});
  function failure(reply) {
    const code = reply?.error;
    return {error:terminal.includes(code) || ['waiting','offline','checksum'].includes(code) ?
      code : 'unavailable'};
  }
  const post = message => channel.postMessage(message);
  async function bounded(message) {
    // Interactive choices have no clock. A dropped noninteractive reply
    // must not tie up the only control channel for the life of this page.
    let timer;
    try {
      return await Promise.race([post(message),new Promise(resolve => {
        timer=setTimeout(() => resolve({error:'unavailable'}),timeout);
      })]);
    } catch { return {error:'unavailable'}; }
    finally { clearTimeout(timer); }
  }
  const release = (op, entry) => (op === 'forget' ? post : bounded)({
    space,op,...(entry ? entry.keys : {})
  });

  async function exclusive(task) {
    if (closed) return stale();
    if (!ready || busy) return {error:'unavailable'};
    busy = true;
    const ticket = epoch;
    try { return await task(ticket); }
    catch { return epoch === ticket ? {error:'unavailable'} : stale(); }
    finally { busy = false; }
  }

  function connect(mode, scope) {
    return exclusive(async ticket => {
      if (current) return {error:'unavailable'};
      if (!['create','existing','resume'].includes(mode) ||
          (scope !== undefined && (mode === 'create' || !validScope(scope)))) return {error:'scope'};
      const grant = await post({op:'connect',space,mode,...(scope === undefined ? {} : {scope})});
      if (grant?.cancelled === true) return ticket === epoch ? {cancelled:true} : stale();
      if (!validScope(grant?.scope) || !validLease(grant?.lease)) return failure(grant);
      const keys = {scope:grant.scope,lease:grant.lease};
      const entry = {keys};
      if (ticket !== epoch || grant.space !== space || grant.authorized !== true ||
          (scope !== undefined && keys.scope !== scope)) {
        await release('disconnect', entry);
        return ticket === epoch ? {error:'scope'} : stale();
      }
      current = entry;
      try {
        const control = await controllerFor(keys.scope);
        if (entry !== current) return stale();
        entry.controller = control;
        entry.remote = drive.transport(grant, {filing,from64,post:async message => {
          if (entry !== current || entry.stopped) return stale();
          const reply = await post(message);
          if (entry !== current || entry.stopped) return stale();
          if (terminal.includes(reply?.error)) retire(reply.error);
          return reply;
        }});
        control.connect(entry.remote);
        return {connected:true,scope:keys.scope};
      } catch {
        if (entry !== current) return stale();
        stopLocal(entry, 'disconnected');
        const result = await release('disconnect', entry);
        if (entry === current && (result?.connected === false || terminal.includes(result?.error))) {
          retire('disconnected');
        }
        return {error:'unavailable'};
      }
    });
  }

  async function status() {
    if (closed) return stale();
    if (!ready || busy) return {error:'unavailable'};
    const ticket = epoch, entry = current;
    const info = await bounded({space,op:'status'});
    if (ticket !== epoch || entry !== current || busy) return stale();
    if (terminal.includes(info?.error)) retire(info.error);
    if (typeof info?.connected !== 'boolean' || typeof info.savedFolder !== 'boolean') return failure(info);
    if (!info.connected && current) retire('authority');
    if (info.connected && (!current || current.stopped)) return {error:'unavailable'};
    return {connected:info.connected,savedFolder:info.savedFolder};
  }
  function stop(forget) {
    return exclusive(async ticket => {
      // "Forget" prompts natively. Cancellation must leave a valid session intact.
      const entry = current;
      // Disconnect stops new writes immediately, even if the host reply
      // is lost. Keep only the old handle for an explicit retry or status.
      if (!forget) stopLocal(entry, 'disconnected');
      const result = await release(forget ? 'forget' : 'disconnect', entry);
      if (ticket !== epoch) return stale();
      if (result?.cancelled === true && forget) return {cancelled:true};
      if (result?.connected === false || terminal.includes(result?.error)) {
        retire(result.error || 'disconnected');
      }
      return result?.connected === false ? {connected:false,savedFolder:!!result.savedFolder} : failure(result);
    });
  }
  function close() {
    if (closed) return;
    closed = true;
    host.removeEventListener('personalVaultAccountChanged', accountChanged);
    host.removeEventListener('pagehide', close);
    const entry = current;
    retire('disconnected');
    if (entry) {
      // Navigation also revokes the lease natively if the reply never arrives.
      return release('disconnect', entry).then(() => undefined);
    }
  }
  host.addEventListener('personalVaultAccountChanged', accountChanged);
  host.addEventListener('pagehide', close);
  return {connect,status,disconnect:()=>stop(false),forget:()=>stop(true),close};
}
if (typeof module !== 'undefined') module.exports = storePersonalSession;
