# API Productos

API REST para registrar y consultar productos usando Express, JSON y `req.body`.

## Instalación

```bash
npm install
npm start
```

Servidor en `http://localhost:3000`.

## Modelo

```json
{
  "id": 1,
  "nombre": "Laptop Lenovo",
  "precio": 3500000,
  "stock": 10,
  "categoria": "Tecnologia",
  "marca": "Lenovo"
}
```

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| POST | /productos | Registrar producto |
| GET | /productos | Listar productos |
| GET | /productos/:id | Consultar producto por ID |
| GET | /productos/buscar?nombre=laptop | Buscar por nombre |
| GET | /productos/categoria/:categoria | Buscar por categoría |

## Validaciones

Si `nombre`, `precio`, `stock`, `categoria` o `marca` son inválidos (faltantes, precio <= 0 o stock < 0), la API responde:

```json
{ "mensaje": "Datos inválidos" }
```

con código `400`.
