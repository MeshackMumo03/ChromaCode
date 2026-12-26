/**
 * Logs one line per API request: what was asked, the result, how long it took
 * and how big the reply was. "client gave up" means the phone disconnected
 * before the reply was delivered.
 */
function requestLog(req, res, next) {
  const start = Date.now();
  // Never log the query string: it can hold a login token.
  const path = req.originalUrl.split('?')[0];
  if (path === '/api/health') return next();

  res.on('close', () => {
    const result = res.writableFinished ? res.statusCode : 'client gave up';
    const size = res.getHeader('content-length') ?? '?';
    // Fixed format string: the path is client-controlled and may contain %s etc.
    console.log('%s %s -> %s, %dms, %s bytes', req.method, path, result, Date.now() - start, size);
  });
  next();
}

module.exports = requestLog;
