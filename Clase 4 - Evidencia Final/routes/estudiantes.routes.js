const { Router } = require("express");
const { estudiantes, getNextId } = require("../data/estudiantes");
const validarNombre = require("../middlewares/validarNombre");
const validarCorreo = require("../middlewares/validarCorreo");
const validarEdad = require("../middlewares/validarEdad");

const router = Router();

router.get("/", (req, res) => {
  res.status(200).json(estudiantes);
});

router.post("/", validarNombre, validarCorreo, validarEdad, (req, res) => {
  const { nombre, correo, edad } = req.body;

  const nuevoEstudiante = {
    id: getNextId(),
    nombre,
    correo,
    edad: Number(edad)
  };

  estudiantes.push(nuevoEstudiante);
  res.status(201).json(nuevoEstudiante);
});

router.put("/:id", validarNombre, validarCorreo, validarEdad, (req, res) => {
  const id = Number(req.params.id);
  const estudiante = estudiantes.find((e) => e.id === id);

  if (!estudiante) {
    return res.status(404).json({ mensaje: "Estudiante no encontrado" });
  }

  const { nombre, correo, edad } = req.body;
  estudiante.nombre = nombre;
  estudiante.correo = correo;
  estudiante.edad = Number(edad);

  res.status(200).json(estudiante);
});

router.delete("/:id", (req, res) => {
  const id = Number(req.params.id);
  const index = estudiantes.findIndex((e) => e.id === id);

  if (index === -1) {
    return res.status(404).json({ mensaje: "Estudiante no encontrado" });
  }

  const [eliminado] = estudiantes.splice(index, 1);
  res.status(200).json({ mensaje: "Estudiante eliminado", estudiante: eliminado });
});

module.exports = router;
