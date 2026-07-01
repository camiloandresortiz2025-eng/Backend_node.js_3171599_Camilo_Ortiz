const express = require("express");
const logMiddleware = require("./middlewares/log.middleware");
const estudiantesRoutes = require("./routes/estudiantes.routes");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(logMiddleware);

app.use("/estudiantes", estudiantesRoutes);

app.listen(PORT, () => {
  console.log(`Servidor activo en http://localhost:${PORT}`);
});
