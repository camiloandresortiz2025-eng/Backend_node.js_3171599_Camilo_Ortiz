function validarNombre(req, res, next) {
  const { nombre } = req.body;

  if (!nombre || typeof nombre !== "string" || nombre.trim() === "") {
    return res.status(400).json({ mensaje: "Nombre requerido" });
  }

  next();
}

module.exports = validarNombre;
