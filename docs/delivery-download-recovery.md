# Recoverable delivery downloads

The previous download-all loop could request more than the server's 60-per-minute
limit and continued requesting files after an error. Clients could not identify
which earlier files a retry would start again.

The delivery page now uses `useDeliveryDownloads` to serialize both individual
and queue requests with at least 1.1 seconds between request starts. This stays
below the current 60-per-minute policy in one mounted page. A shared session in
another tab can still consume the same quota: any HTTP 429 pauses the queue for
60 seconds, then enables an explicit resume. This cooldown matches the current
server policy; changing that policy requires updating the client constant too.

A network, permission or missing-link failure stops the queue at the affected
photograph. Resume skips photographs already handed to the browser. Individual
controls can retry a specific photograph, and a completed queue offers an explicit
"Download all again" action. Pause retains progress; leaving the route aborts the
active request and pending timer. Route checks also guard the interval before
React's unmount cleanup runs. Different galleries have separate component state.

Progress and errors are announced accessibly. A successful API capability and
anchor click mean a file was handed to the browser, not that it was saved. The
browser may require permission for multiple downloads or block them. The page
explains this and retains individual controls. No ZIPs, persisted credentials,
background downloads or server limit changes are introduced.

Progress exists only while this page remains mounted. Refreshing or leaving resets
it; already started browser transfers cannot be recalled. The tests use synthetic
files, a virtual clock, and fixture-backed API responses. They cover a 64-file
rate-limited fixture, HTTP 429 cooldown/resume at phone and desktop widths, network
recovery, navigation cancellation and explicit pause/resume. These checks do not
certify production storage or operating-system file-save completion.
