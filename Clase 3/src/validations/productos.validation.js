function validarProducto(body) {
  const { nombre, precio, stock, categoria, marca } = body;

  if (!nombre || typeof nombre !== "string" || nombre.trim() === "") return false;
  if (precio === undefined || precio === null || isNaN(precio) || Number(precio) <= 0) return false;
  if (stock === undefined || stock === null || isNaN(stock) || Number(stock) < 0) return false;
  if (!categoria || typeof categoria !== "string" || categoria.trim() === "") return false;
  if (!marca || typeof marca !== "string" || marca.trim() === "") return false;

  return true;
}

module.exports = { validarProducto };
