const { productos, getNextId } = require("../data/productos");
const { validarProducto } = require("../validations/productos.validation");

function registrarProducto(req, res) {
  const { nombre, precio, stock, categoria, marca } = req.body;

  if (!validarProducto(req.body)) {
    return res.status(400).json({ mensaje: "Datos inválidos" });
  }

  const nuevoProducto = {
    id: getNextId(),
    nombre,
    precio: Number(precio),
    stock: Number(stock),
    categoria,
    marca
  };

  productos.push(nuevoProducto);
  res.status(201).json(nuevoProducto);
}

function listarProductos(req, res) {
  res.status(200).json(productos);
}

function consultarPorId(req, res) {
  const id = Number(req.params.id);
  const producto = productos.find((p) => p.id === id);

  if (!producto) {
    return res.status(404).json({ mensaje: "Producto no encontrado" });
  }

  res.status(200).json(producto);
}

function buscarPorNombre(req, res) {
  const { nombre } = req.query;

  if (!nombre) {
    return res.status(400).json({ mensaje: "Datos inválidos" });
  }

  const resultado = productos.filter((p) =>
    p.nombre.toLowerCase().includes(nombre.toLowerCase())
  );

  res.status(200).json(resultado);
}

function buscarPorCategoria(req, res) {
  const { categoria } = req.params;

  const resultado = productos.filter(
    (p) => p.categoria.toLowerCase() === categoria.toLowerCase()
  );

  res.status(200).json(resultado);
}

module.exports = {
  registrarProducto,
  listarProductos,
  consultarPorId,
  buscarPorNombre,
  buscarPorCategoria
};
