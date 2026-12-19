// Both APIs share a guest cookie. Let the first response set it before another
// tab starts a book or PDF request.
export function guestSampleRequest(request, signal) {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request('onlibry-guest-sample', { signal }, request) : request();
}
