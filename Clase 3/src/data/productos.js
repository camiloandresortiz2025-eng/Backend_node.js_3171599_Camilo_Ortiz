let productos = [];
let nextId = 1;

module.exports = {
  productos,
  getNextId: () => nextId++
};
