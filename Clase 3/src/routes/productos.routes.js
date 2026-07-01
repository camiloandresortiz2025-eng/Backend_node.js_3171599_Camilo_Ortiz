const { Router } = require("express");
const {
  registrarProducto,
  listarProductos,
  consultarPorId,
  buscarPorNombre,
  buscarPorCategoria
} = require("../controllers/productos.controller");

const router = Router();

router.post("/", registrarProducto);
router.get("/", listarProductos);
router.get("/buscar", buscarPorNombre);
router.get("/categoria/:categoria", buscarPorCategoria);
router.get("/:id", consultarPorId);

module.exports = router;
