function validarEdad(req, res, next) {
  const { edad } = req.body;

  if (edad === undefined || edad === null || isNaN(edad) || Number(edad) < 18) {
    return res.status(400).json({ mensaje: "Edad mínima 18 años" });
  }

  next();
}

module.exports = validarEdad;
