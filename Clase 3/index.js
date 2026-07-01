const express = require("express");
const productosRoutes = require("./src/routes/productos.routes");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use("/productos", productosRoutes);

app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
