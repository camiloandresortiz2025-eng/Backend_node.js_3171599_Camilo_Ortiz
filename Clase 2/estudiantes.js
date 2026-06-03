// =============================================
// SISTEMA DE GESTIÓN DE ESTUDIANTES
// Clase 2 - Backend Node.js
// Camilo Ortiz - 3171599
// =============================================

// --- ESTRUCTURA DE DATOS ---
// Array principal de estudiantes (cada uno es un objeto)
let estudiantes = [];

// --- FUNCIONES PRINCIPALES ---

/**
 * Agrega un nuevo estudiante al sistema
 * @param {string} nombre
 * @param {number} edad
 * @param {number[]} notas - Array de notas numéricas
 */
function agregarEstudiante(nombre, edad, notas) {
  const promedio = calcularPromedio(notas);
  const estudiante = {
    id: estudiantes.length + 1,
    nombre,
    edad,
    notas,
    promedio: parseFloat(promedio.toFixed(2)),
    aprobado: promedio >= 3.0
  };
  estudiantes.push(estudiante);
  console.log(`✅ Estudiante agregado: ${nombre} (Promedio: ${estudiante.promedio})`);
}

/**
 * Busca un estudiante por nombre (find)
 * @param {string} nombre
 */
function buscarEstudiante(nombre) {
  const encontrado = estudiantes.find(
    e => e.nombre.toLowerCase() === nombre.toLowerCase()
  );
  if (encontrado) {
    console.log("\n🔍 Estudiante encontrado:");
    console.log(encontrado);
  } else {
    console.log(`\n❌ No se encontró ningún estudiante con el nombre: ${nombre}`);
  }
  return encontrado;
}

/**
 * Filtra y retorna solo los estudiantes aprobados (filter)
 */
function filtrarAprobados() {
  const aprobados = estudiantes.filter(e => e.aprobado);
  console.log(`\n✔️  Estudiantes aprobados (${aprobados.length}):`);
  aprobados.map(e => console.log(`   - ${e.nombre}: ${e.promedio}`));
  return aprobados;
}

/**
 * Calcula el promedio de un array de notas (reduce)
 * @param {number[]} notas
 */
function calcularPromedio(notas) {
  const suma = notas.reduce((acumulado, nota) => acumulado + nota, 0);
  return suma / notas.length;
}

/**
 * Calcula el promedio general de todos los estudiantes (map + reduce)
 */
function calcularPromedioGeneral() {
  if (estudiantes.length === 0) {
    console.log("⚠️  No hay estudiantes registrados.");
    return 0;
  }
  const promedios = estudiantes.map(e => e.promedio);
  const suma = promedios.reduce((acc, p) => acc + p, 0);
  const promedioGeneral = parseFloat((suma / promedios.length).toFixed(2));
  console.log(`\n📊 Promedio general del curso: ${promedioGeneral}`);
  return promedioGeneral;
}

/**
 * Muestra todos los estudiantes registrados
 */
function mostrarTodos() {
  console.log(`\n📋 Lista de estudiantes (${estudiantes.length} en total):`);
  estudiantes.map(e =>
    console.log(`   [${e.id}] ${e.nombre} | Edad: ${e.edad} | Promedio: ${e.promedio} | ${e.aprobado ? "✅ Aprobado" : "❌ Reprobado"}`)
  );
}

// =============================================
// --- EJECUCIÓN / DEMOSTRACIÓN DEL SISTEMA ---
// =============================================

console.log("=== SISTEMA DE GESTIÓN DE ESTUDIANTES ===\n");

// Agregar estudiantes
agregarEstudiante("Carlos Pérez",   20, [4.5, 3.8, 4.0, 3.5]);
agregarEstudiante("Laura Gómez",    22, [2.5, 2.8, 3.0, 2.9]);
agregarEstudiante("Andrés Torres",  19, [4.8, 4.9, 5.0, 4.7]);
agregarEstudiante("María López",    21, [1.5, 2.0, 2.5, 1.8]);
agregarEstudiante("Juan Rodríguez", 23, [3.5, 3.0, 3.8, 3.2]);

// Mostrar todos
mostrarTodos();

// Buscar un estudiante
buscarEstudiante("Laura Gómez");
buscarEstudiante("Pedro Ramírez"); // No existe

// Filtrar aprobados
filtrarAprobados();

// Promedio general
calcularPromedioGeneral();
