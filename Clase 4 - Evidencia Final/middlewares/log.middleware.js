function logMiddleware(req, res, next) {
  const fecha = new Date().toLocaleString();
  console.log(`${req.method} - ${req.url} - ${fecha}`);
  next();
}

module.exports = logMiddleware;
