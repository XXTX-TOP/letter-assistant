# Local semantic-completion session
The user explicitly enables Qwen3 semantic completion once for the current
application session; launch remains disabled and no unrequested model or
download is selected. Ready indicates the actual worker's verified-ready
message. On a committed edit the next event turn checks the local dictionary first.
An eligible miss can request a suggestion immediately, without an idle period.
Unconfirmed composition never starts inference. The controller retains a
single active call and at most the newest pending edit. The native worker
validates the previous receipt before consuming its replacement. Waiting
counts towards the original request deadline.

Opening manual local AI review (including quick actions), local functions or
model management temporarily pauses only an already verified ready session.
It cancels outstanding suggestions and ends the worker to release memory.
When the actual manual selection/sheet has ended and cancelled model tasks
have drained, the one matching pause token permits restarting the same
locally configured Qwen3 worker; signed model verification occurs before
ready. No request is started just by resuming. A missing or changed runtime,
new sheet, unsafe navigation, failure/stuck worker, loading interrupted before
verification, stale callback or explicit off fails closed. User authorization
is not persisted across app restarts, and no worker auto-starts after crashes.
Neither document content nor config identity is stored by this lifecycle.

The Edit item indicates off/loading/ready/paused. This narrow follow-up does
not reorganize menus or alter selection, document mutation or tool permissions.
The actual native synthetic policy/lifecycle test is in the existing
`tests/native.sh` gate. `Semantic session lifecycle` separately exercises
the actual browser provider with a fake bridge in an offline Chromium; it
does not test real model inference or AppKit window presentation. The shared
editor tests exercise immediate scheduling, marked input and acceptance.
The separate reviewed PR window job verifies a real AppKit control with
synthetic input. Measurements with a live model require a dedicated run.
