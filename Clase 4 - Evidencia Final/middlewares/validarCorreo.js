function validarCorreo(req, res, next) {
  const { correo } = req.body;
  const formatoValido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!correo || typeof correo !== "string" || !formatoValido.test(correo)) {
    return res.status(400).json({ mensaje: "Correo requerido o inválido" });
  }

  next();
}

module.exports = validarCorreo;
