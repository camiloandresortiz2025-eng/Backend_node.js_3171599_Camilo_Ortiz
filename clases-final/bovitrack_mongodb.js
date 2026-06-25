// ══════════════════════════════════════════════════════════════════════════════
// BOVITRACK — Script de Migración Relacional → MongoDB
// Proyecto Final: Bases de Datos NoSQL
// ══════════════════════════════════════════════════════════════════════════════
//
// DECISIONES DE DISEÑO
// ─────────────────────────────────────────────────────────────────────────────
// 1. COLECCIONES PRINCIPALES (8):
//    usuarios, fincas, bovinos, inventario, eventos_sanitarios,
//    produccion, registros_economicos, tareas
//
// 2. DOCUMENTOS EMBEBIDOS (embed) cuando:
//    - La data "pertenece" al padre y no tiene vida propia (1:1 fuerte).
//    - Se consulta siempre junto al padre.
//    - El sub-documento no supera ~16 MB (límite de BSON).
//    Ejemplos: permisos en rol, identificaciones del bovino, pesajes recientes.
//
// 3. REFERENCIAS ($ref / _id externo) cuando:
//    - La entidad se consulta de forma independiente.
//    - La relación es M:N (bovino ↔ finca, usuario ↔ varias fincas).
//    - El array embebido podría crecer sin límite (historial de movimientos).
//    Ejemplos: farm_id en bovino, bovine_id en produccion.
//
// 4. COLECCIONES SECUNDARIAS / CATÁLOGOS (2):
//    catalogos_ubicacion, catalogos_sistema
//    (departamentos/municipios y roles/propósitos no cambian a menudo)
//
// ══════════════════════════════════════════════════════════════════════════════

// ── 0. Crear y seleccionar la base de datos ──────────────────────────────────
use("bovitrack_nosql");

// ── Limpiar colecciones si existen (útil para re-ejecutar el script) ─────────
db.usuarios.drop();
db.fincas.drop();
db.bovinos.drop();
db.inventario.drop();
db.eventos_sanitarios.drop();
db.produccion.drop();
db.registros_economicos.drop();
db.tareas.drop();
db.documentos.drop();
db.catalogos_ubicacion.drop();
db.catalogos_sistema.drop();
db.logs_auditoria.drop();

print("✓ Base de datos limpia y lista.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 1: usuarios
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Se EMBEBEN los tokens temporales (reset, verificación) como arrays
//     con TTL implícito, ya que solo se consultan junto al usuario y son
//     pocos y efímeros.
//   - La relación usuario ↔ finca se maneja desde la colección `fincas`
//     (un usuario puede pertenecer a muchas fincas con distintos roles),
//     evitando arrays que crezcan sin control en el documento de usuario.
// ════════════════════════════════════════════════════════════════════════════
db.usuarios.insertMany([
  {
    _id: ObjectId(),
    // Datos personales
    nombres: "Luis",
    apellidos: "Barbosa",
    tipo_documento: "CC",         // CC | CE | TI | PP | NIT
    numero_documento: "80123456",
    email: "luis@haciendaporvenir.co",
    telefono: "+57 300 123 4567",
    password_hash: "$2b$12$hasheado_con_bcrypt_nunca_texto_plano",

    // Estado de la cuenta
    activo: true,
    email_verificado: true,
    version_token: 0,             // Se incrementa al hacer logout para invalidar JWTs

    // Consentimientos legales (requisito SENA / LGPD Colombia)
    consentimientos: {
      terminos_aceptados: true,
      politica_datos_aceptada: true,
      fecha_terminos: ISODate("2026-01-10T08:00:00Z"),
      fecha_politica: ISODate("2026-01-10T08:00:00Z")
    },

    // Tokens temporales embebidos (máx. 2-3 a la vez, se limpian al usarse)
    tokens_recuperacion: [
      // { token: "abc123", expira_en: ISODate("..."), usado: false, creado_en: ISODate("...") }
    ],
    tokens_verificacion_email: [],

    // Solicitudes de reactivación si la cuenta fue desactivada
    solicitudes_reactivacion: [
      // { motivo: "...", estado: "pendiente|aprobado|rechazado",
      //   revisado_por: ObjectId("..."), creado_en: ISODate("..."), revisado_en: ISODate("...") }
    ],

    creado_en: ISODate("2026-01-10T08:00:00Z"),
    actualizado_en: ISODate("2026-01-10T08:00:00Z")
  },
  {
    _id: ObjectId(),
    nombres: "María",
    apellidos: "González",
    tipo_documento: "CC",
    numero_documento: "52987654",
    email: "maria.vet@haciendaporvenir.co",
    telefono: "+57 312 456 7890",
    password_hash: "$2b$12$hasheado_con_bcrypt_ejemplo",
    activo: true,
    email_verificado: true,
    version_token: 0,
    consentimientos: {
      terminos_aceptados: true,
      politica_datos_aceptada: true,
      fecha_terminos: ISODate("2026-02-01T09:00:00Z"),
      fecha_politica: ISODate("2026-02-01T09:00:00Z")
    },
    tokens_recuperacion: [],
    tokens_verificacion_email: [],
    solicitudes_reactivacion: [],
    creado_en: ISODate("2026-02-01T09:00:00Z"),
    actualizado_en: ISODate("2026-02-01T09:00:00Z")
  }
]);
print("✓ Colección 'usuarios' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 2: fincas
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Se EMBEBE la lista de miembros (members[]) con su rol, ya que la
//     consulta más común es "¿qué usuarios tiene esta finca y con qué rol?"
//     y el número de miembros por finca es acotado (típicamente < 50).
//   - Se EMBEBEN los permisos de cada rol directamente en el miembro
//     (desnormalización intencional) para evitar $lookup en cada validación.
//   - Se EMBEBEN los lotes (land_plots[]) y potreros (paddocks[]) porque
//     su ciclo de vida está completamente ligado a la finca y se consultan
//     siempre en contexto de ella.
//   - Las invitaciones pendientes se embeben como array de tamaño acotado.
// ════════════════════════════════════════════════════════════════════════════
const farmId1 = ObjectId();
const farmId2 = ObjectId();

db.fincas.insertMany([
  {
    _id: farmId1,
    // Identificación
    identificador: "FIN-001-ANT",   // Código único de finca
    nombre: "Hacienda El Porvenir",
    propietario_id: ObjectId(),     // Referencia a usuarios._id

    // Ubicación
    ubicacion: {
      departamento: "Antioquia",
      codigo_dane_depto: "05",
      municipio: "Rionegro",
      codigo_dane_mpio: "05615",
      direccion: "Vereda La Esperanza, Km 5",
      telefono_finca: "+57 300 987 6543"
    },

    // Configuración
    area_total: 150.00,
    unidad_area: "hectareas",
    proposito: "Doble propósito",   // Referencia al catálogo (desnormalizado por legibilidad)
    activa: true,

    // Miembros con roles y permisos embebidos
    // Decisión: embed porque se accede en CADA request de autorización
    miembros: [
      {
        usuario_id: ObjectId(),     // Referencia a usuarios._id
        nombre_completo: "Luis Barbosa",   // Desnormalizado para display rápido
        email: "luis@haciendaporvenir.co",
        rol: "Administrador",
        permisos: {                 // Embebidos para validación sin $lookup
          fincas:           { crear: true,  leer: true,  editar: true,  eliminar: true },
          bovinos:          { crear: true,  leer: true,  editar: true,  eliminar: true },
          alimentacion:     { crear: true,  leer: true,  editar: true,  eliminar: true },
          tratamientos:     { crear: true,  leer: true,  editar: true,  eliminar: true },
          reproduccion:     { crear: true,  leer: true,  editar: true,  eliminar: true },
          produccion_leche: { crear: true,  leer: true,  editar: true,  eliminar: true },
          planes_sanitarios:{ crear: true,  leer: true,  editar: true,  eliminar: true },
          reportes:         { crear: true,  leer: true,  editar: true,  eliminar: true },
          usuarios:         { crear: true,  leer: true,  editar: true,  eliminar: true }
        },
        activo: true,
        asignado_en: ISODate("2026-01-10T08:00:00Z"),
        asignado_por: null
      },
      {
        usuario_id: ObjectId(),
        nombre_completo: "María González",
        email: "maria.vet@haciendaporvenir.co",
        rol: "Veterinario",
        permisos: {
          fincas:           { crear: false, leer: true,  editar: false, eliminar: false },
          bovinos:          { crear: false, leer: true,  editar: true,  eliminar: false },
          alimentacion:     { crear: false, leer: true,  editar: false, eliminar: false },
          tratamientos:     { crear: true,  leer: true,  editar: true,  eliminar: true  },
          reproduccion:     { crear: true,  leer: true,  editar: true,  eliminar: true  },
          produccion_leche: { crear: false, leer: true,  editar: false, eliminar: false },
          planes_sanitarios:{ crear: true,  leer: true,  editar: true,  eliminar: true  },
          reportes:         { crear: false, leer: true,  editar: false, eliminar: false },
          usuarios:         { crear: false, leer: false, editar: false, eliminar: false }
        },
        activo: true,
        asignado_en: ISODate("2026-02-01T09:00:00Z"),
        asignado_por: ObjectId()
      }
    ],

    // Invitaciones pendientes (se eliminan al ser usadas)
    invitaciones_pendientes: [
      {
        email_invitado: "juan.operario@ejemplo.com",
        rol_asignado: "Operario",
        token: "tok_inv_abc123xyz",
        expira_en: ISODate("2026-07-01T00:00:00Z"),
        usado: false,
        invitado_por: ObjectId(),
        creado_en: ISODate("2026-06-20T10:00:00Z")
      }
    ],

    // Lotes de tierra EMBEBIDOS (ciclo de vida 100% ligado a la finca)
    lotes: [
      {
        _id: ObjectId(),
        nombre: "Lote Norte",
        area: 50.00,
        unidad_area: "hectareas",
        tipo_uso: "pastoreo",
        capacidad_maxima: 80,
        ubicacion_referencia: "Sector norte lindando con quebrada",
        activo: true,
        creado_en: ISODate("2026-01-10T08:00:00Z")
      },
      {
        _id: ObjectId(),
        nombre: "Lote Sur",
        area: 40.00,
        unidad_area: "hectareas",
        tipo_uso: "pastoreo",
        capacidad_maxima: 60,
        ubicacion_referencia: "Sector sur, acceso por carretera principal",
        activo: true,
        creado_en: ISODate("2026-01-10T08:00:00Z")
      },
      {
        _id: ObjectId(),
        nombre: "Lote de Cultivo",
        area: 30.00,
        unidad_area: "hectareas",
        tipo_uso: "cultivo",
        capacidad_maxima: 0,
        ubicacion_referencia: "Zona este, terreno plano",
        activo: true,
        creado_en: ISODate("2026-01-10T08:00:00Z")
      }
    ],

    // Potreros EMBEBIDOS (subdivisiones de pastoreo)
    potreros: [
      {
        _id: ObjectId(),
        nombre: "Potrero 1",
        area_hectareas: 10.00,
        capacidad_maxima: 25,
        estado_cobertura: "bueno",
        tipo_pasto: "kikuyo",
        estado: "libre",          // libre | ocupado | en_descanso
        fecha_inicio_descanso: null,
        fecha_fin_descanso: null,
        activo: true,
        creado_en: ISODate("2026-01-10T08:00:00Z")
      },
      {
        _id: ObjectId(),
        nombre: "Potrero 2",
        area_hectareas: 8.00,
        capacidad_maxima: 20,
        estado_cobertura: "bueno",
        tipo_pasto: "brachiaria",
        estado: "ocupado",
        fecha_inicio_descanso: null,
        fecha_fin_descanso: null,
        activo: true,
        creado_en: ISODate("2026-01-10T08:00:00Z")
      },
      {
        _id: ObjectId(),
        nombre: "Potrero 3",
        area_hectareas: 12.00,
        capacidad_maxima: 30,
        estado_cobertura: "regular",
        tipo_pasto: "estrella",
        estado: "en_descanso",
        fecha_inicio_descanso: ISODate("2026-06-09T00:00:00Z"),
        fecha_fin_descanso: ISODate("2026-07-09T00:00:00Z"),
        activo: true,
        creado_en: ISODate("2026-01-10T08:00:00Z")
      }
    ],

    creado_en: ISODate("2026-01-10T08:00:00Z"),
    actualizado_en: ISODate("2026-06-01T10:00:00Z")
  },
  {
    _id: farmId2,
    identificador: "FIN-002-CUN",
    nombre: "Finca La Esperanza",
    propietario_id: ObjectId(),
    ubicacion: {
      departamento: "Cundinamarca",
      codigo_dane_depto: "25",
      municipio: "Zipaquirá",
      codigo_dane_mpio: "25899",
      direccion: "Vereda El Común, Km 3",
      telefono_finca: "+57 310 111 2222"
    },
    area_total: 80.00,
    unidad_area: "hectareas",
    proposito: "Lechería",
    activa: true,
    miembros: [
      {
        usuario_id: ObjectId(),
        nombre_completo: "Carlos Ramírez",
        email: "carlos@fincaesperanza.co",
        rol: "Administrador",
        permisos: {
          fincas:           { crear: true, leer: true, editar: true, eliminar: true },
          bovinos:          { crear: true, leer: true, editar: true, eliminar: true },
          alimentacion:     { crear: true, leer: true, editar: true, eliminar: true },
          tratamientos:     { crear: true, leer: true, editar: true, eliminar: true },
          reproduccion:     { crear: true, leer: true, editar: true, eliminar: true },
          produccion_leche: { crear: true, leer: true, editar: true, eliminar: true },
          planes_sanitarios:{ crear: true, leer: true, editar: true, eliminar: true },
          reportes:         { crear: true, leer: true, editar: true, eliminar: true },
          usuarios:         { crear: true, leer: true, editar: true, eliminar: true }
        },
        activo: true,
        asignado_en: ISODate("2026-03-01T08:00:00Z"),
        asignado_por: null
      }
    ],
    invitaciones_pendientes: [],
    lotes: [
      {
        _id: ObjectId(),
        nombre: "Lote Lechero A",
        area: 35.00,
        unidad_area: "hectareas",
        tipo_uso: "pastoreo",
        capacidad_maxima: 50,
        ubicacion_referencia: "Zona sur, terreno plano",
        activo: true,
        creado_en: ISODate("2026-03-01T08:00:00Z")
      }
    ],
    potreros: [],
    creado_en: ISODate("2026-03-01T08:00:00Z"),
    actualizado_en: ISODate("2026-03-01T08:00:00Z")
  }
]);
print("✓ Colección 'fincas' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 3: bovinos
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Se EMBEBEN las identificaciones (aretes, chips, tatuajes) porque son
//     pocas (2-5) y siempre se consultan con el animal.
//   - El historial de pesajes se EMBEBE como array de últimos 12 registros
//     y el peso actual se desnormaliza en el campo raíz para consulta rápida.
//     Los pesajes más antiguos se archivan en la colección `produccion`.
//   - Los planes sanitarios se almacenan como REFERENCIA en `eventos_sanitarios`
//     porque pueden crecer mucho y se consultan de forma independiente para
//     generar alertas de calendario.
//   - La genealogía usa REFERENCIAS (padre_id, madre_id) ya que un bovino
//     puede ser padre/madre de docenas de animales.
//   - `finca_id` y `lote_id` son REFERENCIAS para soportar traslados.
// ════════════════════════════════════════════════════════════════════════════
const bovinoId1 = ObjectId();
const bovinoId2 = ObjectId();
const bovinoId3 = ObjectId();
const bovinoId4 = ObjectId();

db.bovinos.insertMany([
  {
    _id: bovinoId1,
    finca_id: farmId1,             // Referencia a fincas._id
    lote_id: ObjectId(),           // Referencia a fincas.lotes._id (sub-documento)
    nombre: "Lucero",
    numero_identificacion: "BOV-001",

    // Ficha física
    sexo: "hembra",                // hembra | macho
    raza: "Holstein",
    color: "Blanco y negro",
    marcas: "Mancha negra en lomo lado derecho",

    // Ciclo de vida
    fecha_nacimiento: ISODate("2021-03-15T00:00:00Z"),
    peso_nacimiento_kg: 38.00,
    peso_actual_kg: 520.00,        // Desnormalizado para filtros rápidos
    proposito: "leche",            // leche | carne | cria | doble_proposito
    estado: "activo",              // activo | vendido | muerto | transferido

    // Entrada a la finca
    tipo_entrada: "nacimiento",    // nacimiento | compra | transferencia | donacion
    fecha_entrada: ISODate("2021-03-15T00:00:00Z"),
    fecha_salida: null,
    motivo_salida: null,

    // Genealogía (REFERENCIAS, no embed, para soportar árboles genealógicos)
    padre_id: null,                // ObjectId de bovinos._id
    madre_id: null,

    // Identificaciones físicas EMBEBIDAS (pocas, siempre se leen juntas)
    identificaciones: [
      {
        tipo: "arete_metalico",
        valor: "COL-BOV-001-2021",
        ubicacion_cuerpo: "oreja_izquierda",
        fecha_aplicacion: ISODate("2021-03-16T00:00:00Z"),
        observaciones: "Arete oficial MADR Colombia"
      },
      {
        tipo: "microchip",
        valor: "985141000123456",
        ubicacion_cuerpo: "cuello",
        fecha_aplicacion: ISODate("2021-04-01T00:00:00Z"),
        observaciones: "Chip ISO 11784 frecuencia 134.2 kHz"
      }
    ],

    // Últimos 12 pesajes EMBEBIDOS para gráfica rápida de curva de peso
    // (pesajes más antiguos van a colección `produccion.tipo = "pesaje"`)
    ultimos_pesajes: [
      {
        fecha: ISODate("2026-01-15T07:00:00Z"),
        peso_kg: 505.00,
        ganancia_diaria_kg: 0.42,
        condicion_corporal: 3,     // Escala 1-5
        registrado_por: ObjectId(),
        sincronizado: false        // Para futura integración IoT
      },
      {
        fecha: ISODate("2026-03-15T07:00:00Z"),
        peso_kg: 512.00,
        ganancia_diaria_kg: 0.38,
        condicion_corporal: 3,
        registrado_por: ObjectId(),
        sincronizado: false
      },
      {
        fecha: ISODate("2026-05-20T07:00:00Z"),
        peso_kg: 520.00,
        ganancia_diaria_kg: 0.44,
        condicion_corporal: 4,
        registrado_por: ObjectId(),
        sincronizado: false
      }
    ],

    observaciones: "Vaca de alta producción, temperamento tranquilo.",
    activo: true,
    registrado_por: ObjectId(),    // Referencia a usuarios._id
    creado_en: ISODate("2021-03-15T10:00:00Z"),
    actualizado_en: ISODate("2026-05-20T07:00:00Z")
  },
  {
    _id: bovinoId2,
    finca_id: farmId1,
    lote_id: ObjectId(),
    nombre: "Torito",
    numero_identificacion: "BOV-002",
    sexo: "macho",
    raza: "Brahman",
    color: "Gris",
    marcas: null,
    fecha_nacimiento: ISODate("2022-07-01T00:00:00Z"),
    peso_nacimiento_kg: 42.00,
    peso_actual_kg: 480.00,
    proposito: "carne",
    estado: "activo",
    tipo_entrada: "compra",
    fecha_entrada: ISODate("2022-09-15T00:00:00Z"),
    fecha_salida: null,
    motivo_salida: null,
    padre_id: null,
    madre_id: null,
    identificaciones: [
      {
        tipo: "arete_plastico",
        valor: "BOV-002-APC",
        ubicacion_cuerpo: "oreja_derecha",
        fecha_aplicacion: ISODate("2022-09-15T00:00:00Z"),
        observaciones: "Arete de proveedor con código de compra"
      }
    ],
    ultimos_pesajes: [
      {
        fecha: ISODate("2026-04-10T07:00:00Z"),
        peso_kg: 460.00,
        ganancia_diaria_kg: 0.55,
        condicion_corporal: 4,
        registrado_por: ObjectId(),
        sincronizado: false
      },
      {
        fecha: ISODate("2026-06-01T07:00:00Z"),
        peso_kg: 480.00,
        ganancia_diaria_kg: 0.59,
        condicion_corporal: 4,
        registrado_por: ObjectId(),
        sincronizado: false
      }
    ],
    observaciones: "Toro reproductor. Certificado brucelosis negativo.",
    activo: true,
    registrado_por: ObjectId(),
    creado_en: ISODate("2022-09-15T10:00:00Z"),
    actualizado_en: ISODate("2026-06-01T07:00:00Z")
  },
  {
    _id: bovinoId3,
    finca_id: farmId1,
    lote_id: ObjectId(),
    nombre: "Estrella",
    numero_identificacion: "BOV-003",
    sexo: "hembra",
    raza: "Normando",
    color: "Rojo con manchas blancas",
    marcas: "Estrella blanca en frente",
    fecha_nacimiento: ISODate("2020-11-20T00:00:00Z"),
    peso_nacimiento_kg: 36.00,
    peso_actual_kg: 550.00,
    proposito: "leche",
    estado: "activo",
    tipo_entrada: "nacimiento",
    fecha_entrada: ISODate("2020-11-20T00:00:00Z"),
    fecha_salida: null,
    motivo_salida: null,
    padre_id: bovinoId2,           // Referencia a otro bovino de la misma colección
    madre_id: null,
    identificaciones: [
      {
        tipo: "arete_metalico",
        valor: "COL-BOV-003-2020",
        ubicacion_cuerpo: "oreja_izquierda",
        fecha_aplicacion: ISODate("2020-11-21T00:00:00Z"),
        observaciones: null
      }
    ],
    ultimos_pesajes: [
      {
        fecha: ISODate("2026-02-01T07:00:00Z"),
        peso_kg: 540.00,
        ganancia_diaria_kg: 0.30,
        condicion_corporal: 4,
        registrado_por: ObjectId(),
        sincronizado: false
      },
      {
        fecha: ISODate("2026-06-10T07:00:00Z"),
        peso_kg: 550.00,
        ganancia_diaria_kg: 0.28,
        condicion_corporal: 4,
        registrado_por: ObjectId(),
        sincronizado: false
      }
    ],
    observaciones: "Segunda lactancia. Producción promedio 18L/día.",
    activo: true,
    registrado_por: ObjectId(),
    creado_en: ISODate("2020-11-20T10:00:00Z"),
    actualizado_en: ISODate("2026-06-10T07:00:00Z")
  },
  {
    _id: bovinoId4,
    finca_id: farmId1,
    lote_id: ObjectId(),
    nombre: "Rayo",
    numero_identificacion: "BOV-004",
    sexo: "macho",
    raza: "Cebú",
    color: "Blanco",
    marcas: "Joroba pronunciada",
    fecha_nacimiento: ISODate("2023-05-10T00:00:00Z"),
    peso_nacimiento_kg: 40.00,
    peso_actual_kg: 200.00,
    proposito: "cria",
    estado: "activo",
    tipo_entrada: "nacimiento",
    fecha_entrada: ISODate("2023-05-10T00:00:00Z"),
    fecha_salida: null,
    motivo_salida: null,
    padre_id: bovinoId2,           // Referencia: hijo de "Torito"
    madre_id: bovinoId3,           // Referencia: hijo de "Estrella"
    identificaciones: [
      {
        tipo: "tatuaje",
        valor: "R2305",
        ubicacion_cuerpo: "oreja_interna_izquierda",
        fecha_aplicacion: ISODate("2023-05-12T00:00:00Z"),
        observaciones: "Tatuaje de ternero al destete"
      }
    ],
    ultimos_pesajes: [
      {
        fecha: ISODate("2026-05-10T07:00:00Z"),
        peso_kg: 195.00,
        ganancia_diaria_kg: 0.70,
        condicion_corporal: 3,
        registrado_por: ObjectId(),
        sincronizado: false
      },
      {
        fecha: ISODate("2026-06-10T07:00:00Z"),
        peso_kg: 200.00,
        ganancia_diaria_kg: 0.73,
        condicion_corporal: 3,
        registrado_por: ObjectId(),
        sincronizado: false
      }
    ],
    observaciones: "Ternero en fase de levante. Excelente conversión alimenticia.",
    activo: true,
    registrado_por: ObjectId(),
    creado_en: ISODate("2023-05-10T10:00:00Z"),
    actualizado_en: ISODate("2026-06-10T07:00:00Z")
  }
]);
print("✓ Colección 'bovinos' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 4: inventario
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Cada documento representa un INSUMO (alimento, vitamina, suplemento).
//   - El historial de movimientos de stock se REFERENCIA (colección separada
//     `produccion` con tipo="movimiento_stock") porque puede tener miles de
//     registros y se consulta de forma independiente para auditoría.
//   - El stock actual se desnormaliza en el documento raíz para que las
//     alertas de stock bajo sean una simple query sin agregaciones.
// ════════════════════════════════════════════════════════════════════════════
const foodId1 = ObjectId();
const foodId2 = ObjectId();
const foodId3 = ObjectId();

db.inventario.insertMany([
  {
    _id: foodId1,
    finca_id: farmId1,
    nombre: "Concentrado Premium",
    categoria: "concentrado",      // concentrado | forraje | suplemento | vitamina | medicamento
    unidad_medida: "kg",
    stock_actual: 450.00,          // Desnormalizado para alertas rápidas
    alerta_stock_minimo: 100.00,
    costo_por_unidad: 2500.00,     // COP
    proveedor: "Distribuidora Agropecuaria XYZ",
    fecha_vencimiento: ISODate("2027-01-15T00:00:00Z"),
    activo: true,
    creado_en: ISODate("2026-01-10T08:00:00Z"),
    actualizado_en: ISODate("2026-06-17T09:00:00Z")
  },
  {
    _id: foodId2,
    finca_id: farmId1,
    nombre: "Sal Mineralizada",
    categoria: "suplemento",
    unidad_medida: "kg",
    stock_actual: 80.00,
    alerta_stock_minimo: 20.00,
    costo_por_unidad: 1200.00,
    proveedor: "Minerales del Campo SA",
    fecha_vencimiento: ISODate("2027-06-30T00:00:00Z"),
    activo: true,
    creado_en: ISODate("2026-01-10T08:00:00Z"),
    actualizado_en: ISODate("2026-06-10T08:00:00Z")
  },
  {
    _id: foodId3,
    finca_id: farmId1,
    nombre: "Vitamina ADE Injectable",
    categoria: "vitamina",
    unidad_medida: "litros",
    stock_actual: 15.00,
    alerta_stock_minimo: 5.00,
    costo_por_unidad: 35000.00,
    proveedor: "VetFarma Laboratorios",
    fecha_vencimiento: ISODate("2026-12-31T00:00:00Z"),
    activo: true,
    creado_en: ISODate("2026-01-10T08:00:00Z"),
    actualizado_en: ISODate("2026-05-01T08:00:00Z")
  }
]);
print("✓ Colección 'inventario' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 5: eventos_sanitarios
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Una sola colección agrupa PLANES SANITARIOS y TRATAMIENTOS APLICADOS
//     usando el campo `tipo_evento` como discriminador.
//   - Esto simplifica las queries de calendario sanitario (un solo find)
//     y el historial clínico de un animal.
//   - Los síntomas, diagnóstico y observaciones se embeben directamente
//     ya que son datos del evento y no tienen vida independiente.
//   - Referencia a `inventario._id` para los insumos usados (no embed,
//     porque el insumo existe independientemente del evento).
// ════════════════════════════════════════════════════════════════════════════
db.eventos_sanitarios.insertMany([
  // --- PLAN SANITARIO (configuración recurrente) ---
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_evento: "plan_sanitario",     // plan_sanitario | tratamiento_aplicado
    nombre_producto: "Vacuna Fiebre Aftosa",
    tipo_tratamiento: "vacuna",        // vacuna | desparasitacion | suplemento | vitamina | otro
    via_administracion: "intramuscular",
    dosis: "2 mL",
    // Objetivo: bovino individual O lote (nunca ambos)
    bovino_id: bovinoId1,              // Referencia a bovinos._id
    lote_id: null,
    // Programación
    frecuencia_dias: 180,
    ultima_aplicacion: ISODate("2026-01-15T07:00:00Z"),
    proxima_aplicacion: ISODate("2026-07-14T07:00:00Z"),
    observaciones: "Vacunación obligatoria MADR. Aplicar antes de Julio.",
    activo: true,
    creado_por: ObjectId(),
    creado_en: ISODate("2026-01-15T07:00:00Z"),
    actualizado_en: ISODate("2026-01-15T07:00:00Z")
  },
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_evento: "plan_sanitario",
    nombre_producto: "Antiparasitario Ivermectina",
    tipo_tratamiento: "desparasitacion",
    via_administracion: "subcutanea",
    dosis: "1 mL por cada 50 kg de peso vivo",
    bovino_id: null,
    lote_id: ObjectId(),               // Aplica al lote completo
    frecuencia_dias: 90,
    ultima_aplicacion: ISODate("2026-03-20T07:00:00Z"),
    proxima_aplicacion: ISODate("2026-06-18T07:00:00Z"),
    observaciones: "Rotar principio activo cada 2 aplicaciones para evitar resistencia.",
    activo: true,
    creado_por: ObjectId(),
    creado_en: ISODate("2026-03-20T07:00:00Z"),
    actualizado_en: ISODate("2026-03-20T07:00:00Z")
  },

  // --- TRATAMIENTO APLICADO (registro puntual) ---
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_evento: "tratamiento_aplicado",
    nombre_producto: "Oxitetraciclina LA",
    tipo_tratamiento: "antibiotico",
    via_administracion: "intramuscular",
    dosis: "1 mL por cada 10 kg de peso",
    bovino_id: bovinoId1,
    lote_id: null,
    // Solo en tratamientos aplicados
    fecha_aplicacion: ISODate("2026-04-05T08:30:00Z"),
    proxima_aplicacion_fecha: ISODate("2026-04-12T08:30:00Z"),
    diagnostico: "Infección respiratoria leve",
    sintomas: "Secreción nasal, temperatura 39.8°C, tos esporádica",
    observaciones: "Monitorear temperatura cada 24h. Repetir si no mejora en 72h.",
    insumo_id: null,               // Referencia a inventario._id si consumió insumo
    aplicado_por: ObjectId(),      // Referencia a usuarios._id (veterinario)
    creado_en: ISODate("2026-04-05T08:30:00Z"),
    actualizado_en: ISODate("2026-04-05T08:30:00Z")
  },

  // --- EVENTO REPRODUCTIVO (servicio, diagnóstico, parto) ---
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_evento: "reproductivo",
    subtipo: "servicio",               // servicio | diagnostico_gestacion | parto | destete
    bovino_id: bovinoId3,             // La hembra
    toro_id: bovinoId2,               // El macho (referencia)
    cria_id: null,                    // Se llena al registrar el parto
    fecha_evento: ISODate("2026-01-20T00:00:00Z"),
    resultado: "positivo",            // positivo | negativo | pendiente
    fecha_probable_parto: ISODate("2026-10-28T00:00:00Z"),
    observaciones: "Servicio natural. Confirmado por ecografía a los 35 días.",
    registrado_por: ObjectId(),
    creado_en: ISODate("2026-01-20T10:00:00Z"),
    actualizado_en: ISODate("2026-03-01T10:00:00Z")
  }
]);
print("✓ Colección 'eventos_sanitarios' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 6: produccion
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Colección polimórfica: agrupa registros de LECHE, CONSUMO DE ALIMENTO,
//     MOVIMIENTOS DE STOCK y MOVIMIENTOS DE ANIMAL usando `tipo_registro`.
//   - Elegimos una sola colección en lugar de cuatro porque comparten la
//     estructura base (finca, fecha, usuario) y se consultan juntos en reportes.
//   - Todos los datos de un evento de producción se EMBEBEN en el documento
//     ya que no tienen sub-entidades independientes.
// ════════════════════════════════════════════════════════════════════════════
db.produccion.insertMany([
  // --- PRODUCCIÓN DE LECHE ---
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_registro: "produccion_leche",
    bovino_id: bovinoId1,          // Referencia a bovinos._id
    lote_id: null,
    fecha_ordeno: ISODate("2026-06-20T05:30:00Z"),
    cantidad_litros: 18.50,
    tipo_ordeno: "mecanico",       // mecanico | manual
    sesion_ordeno: "manana",       // manana | tarde | noche
    observaciones: null,
    registrado_por: ObjectId(),
    creado_en: ISODate("2026-06-20T05:45:00Z")
  },
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_registro: "produccion_leche",
    bovino_id: bovinoId3,
    lote_id: null,
    fecha_ordeno: ISODate("2026-06-20T05:30:00Z"),
    cantidad_litros: 16.00,
    tipo_ordeno: "mecanico",
    sesion_ordeno: "manana",
    observaciones: "Producción ligeramente baja. Revisar alimentación.",
    registrado_por: ObjectId(),
    creado_en: ISODate("2026-06-20T05:50:00Z")
  },

  // --- CONSUMO DE ALIMENTO ---
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_registro: "consumo_alimento",
    bovino_id: null,
    lote_id: ObjectId(),            // Se dio al lote completo
    insumo_id: foodId1,             // Referencia a inventario._id
    nombre_insumo: "Concentrado Premium",  // Desnormalizado para historial
    cantidad: 25.00,
    unidad: "kg",
    fecha_consumo: ISODate("2026-06-20T06:00:00Z"),
    observaciones: "Suplemento post-ordeño",
    registrado_por: ObjectId(),
    creado_en: ISODate("2026-06-20T06:15:00Z")
  },

  // --- MOVIMIENTO DE STOCK ---
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_registro: "movimiento_stock",
    insumo_id: foodId1,
    nombre_insumo: "Concentrado Premium",
    tipo_movimiento: "compra",      // compra | consumo | ajuste | vencimiento
    cantidad: 500.00,
    costo_unitario: 2500.00,
    costo_total: 1250000.00,
    stock_antes: 0.00,              // Trazabilidad de saldos
    stock_despues: 500.00,
    referencia_tipo: null,
    referencia_id: null,
    notas: "Compra inicial para temporada de verano",
    registrado_por: ObjectId(),
    fecha_movimiento: ISODate("2026-05-25T10:00:00Z"),
    creado_en: ISODate("2026-05-25T10:15:00Z")
  },
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_registro: "movimiento_stock",
    insumo_id: foodId1,
    nombre_insumo: "Concentrado Premium",
    tipo_movimiento: "consumo",
    cantidad: -50.00,
    costo_unitario: null,
    costo_total: null,
    stock_antes: 500.00,
    stock_despues: 450.00,
    referencia_tipo: "consumo_alimento",
    referencia_id: ObjectId(),
    notas: "Consumo semanal lote norte",
    registrado_por: ObjectId(),
    fecha_movimiento: ISODate("2026-06-17T06:00:00Z"),
    creado_en: ISODate("2026-06-17T06:00:00Z")
  },

  // --- MOVIMIENTO DE ANIMAL ---
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_registro: "movimiento_animal",
    bovino_id: bovinoId2,
    tipo_movimiento: "compra",      // compra | venta | traslado | nacimiento | muerte
    fecha_movimiento: ISODate("2022-09-15T00:00:00Z"),
    precio: 3800000.00,             // COP
    contraparte_nombre: "Hacienda Los Alpes",
    contraparte_documento: "900123456-1",
    contraparte_telefono: "+57 314 222 3344",
    finca_origen: "Hacienda Los Alpes - Caldas",
    finca_destino: null,
    motivo: "Compra toro reproductor certificado",
    observaciones: "Certificado brucelosis negativo, vacunas al día.",
    registrado_por: ObjectId(),
    creado_en: ISODate("2022-09-15T11:00:00Z"),
    actualizado_en: ISODate("2022-09-15T11:00:00Z")
  },

  // --- PESAJE (histórico) ---
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo_registro: "pesaje",
    bovino_id: bovinoId1,
    peso_kg: 490.00,
    fecha_medicion: ISODate("2025-09-15T07:00:00Z"),
    ganancia_diaria_kg: 0.35,
    condicion_corporal: 3,
    observaciones: null,
    registrado_por: ObjectId(),
    sincronizado: false,
    creado_en: ISODate("2025-09-15T07:30:00Z")
  }
]);
print("✓ Colección 'produccion' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 7: registros_economicos
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Colección independiente porque los registros económicos se consultan
//     para dashboards y reportes de rentabilidad de forma independiente
//     al resto de entidades.
//   - Se usa `referencia_tipo` + `referencia_id` para vincular a otras
//     colecciones sin FK estricta (ej: un ingreso ligado a un movimiento_animal).
// ════════════════════════════════════════════════════════════════════════════
db.registros_economicos.insertMany([
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo: "ingreso",               // ingreso | egreso
    categoria: "venta_leche",      // venta_leche | venta_animal | venta_cria |
                                   // subsidio | compra_insumo | compra_animal |
                                   // servicio_veterinario | transporte | personal |
                                   // mantenimiento | impuesto | otro
    monto: 925000.00,              // COP
    fecha_registro: ISODate("2026-06-20T08:00:00Z"),
    descripcion: "Venta leche 20 junio - 50L a $18,500/L",
    referencia_tipo: "produccion_leche",   // Tipo de colección origen
    referencia_id: ObjectId(),             // ID del registro origen
    registrado_por: ObjectId(),
    creado_en: ISODate("2026-06-20T08:30:00Z"),
    actualizado_en: ISODate("2026-06-20T08:30:00Z")
  },
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo: "egreso",
    categoria: "compra_insumo",
    monto: 1250000.00,
    fecha_registro: ISODate("2026-05-25T10:00:00Z"),
    descripcion: "Compra 500 kg concentrado premium",
    referencia_tipo: "movimiento_stock",
    referencia_id: ObjectId(),
    registrado_por: ObjectId(),
    creado_en: ISODate("2026-05-25T10:30:00Z"),
    actualizado_en: ISODate("2026-05-25T10:30:00Z")
  },
  {
    _id: ObjectId(),
    finca_id: farmId1,
    tipo: "egreso",
    categoria: "servicio_veterinario",
    monto: 180000.00,
    fecha_registro: ISODate("2026-04-05T10:00:00Z"),
    descripcion: "Honorarios veterinaria + medicamento tratamiento respiratorio BOV-001",
    referencia_tipo: "evento_sanitario",
    referencia_id: ObjectId(),
    registrado_por: ObjectId(),
    creado_en: ISODate("2026-04-05T10:00:00Z"),
    actualizado_en: ISODate("2026-04-05T10:00:00Z")
  }
]);
print("✓ Colección 'registros_economicos' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 8: tareas
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Las tareas se almacenan en colección propia porque se consultan
//     por usuario asignado, estado y fecha límite de forma independiente.
//   - Referencias a bovino y lote (opcionales) para contextualizar.
// ════════════════════════════════════════════════════════════════════════════
db.tareas.insertMany([
  {
    _id: ObjectId(),
    finca_id: farmId1,
    titulo: "Aplicar vacuna fiebre aftosa a Lucero",
    descripcion: "Vacunación semestral obligatoria MADR. Usar vacuna del proveedor habitual.",
    tipo_tarea: "sanitaria",       // sanitaria | alimentacion | administrativa | otra
    prioridad: "alta",             // alta | media | baja
    estado: "pendiente",           // pendiente | en_proceso | completada | cancelada
    fecha_limite: ISODate("2026-07-14T17:00:00Z"),
    fecha_completada: null,
    asignado_a: ObjectId(),        // Referencia a usuarios._id
    asignado_por: ObjectId(),
    bovino_id: bovinoId1,          // Contexto: tarea relacionada con este bovino
    lote_id: null,
    observaciones: "Coordinar con veterinaria María González para la aplicación.",
    creado_en: ISODate("2026-06-18T09:00:00Z"),
    actualizado_en: ISODate("2026-06-18T09:00:00Z")
  },
  {
    _id: ObjectId(),
    finca_id: farmId1,
    titulo: "Mover herd a Potrero 1 - rotación mensual",
    descripcion: "Potrero 3 terminó descanso. Trasladar animales del Lote Norte.",
    tipo_tarea: "manejo",
    prioridad: "media",
    estado: "pendiente",
    fecha_limite: ISODate("2026-07-09T08:00:00Z"),
    fecha_completada: null,
    asignado_a: ObjectId(),
    asignado_por: ObjectId(),
    bovino_id: null,
    lote_id: ObjectId(),           // Contexto: tarea sobre este lote
    observaciones: null,
    creado_en: ISODate("2026-06-20T10:00:00Z"),
    actualizado_en: ISODate("2026-06-20T10:00:00Z")
  }
]);
print("✓ Colección 'tareas' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 9: documentos
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Metadatos de archivos adjuntos. El contenido va al filesystem, no a MongoDB.
//   - Polimorfismo: `asociacion_tipo` indica a qué entidad está vinculado.
//   - Soft delete: `eliminado_en` / `eliminado_por` para mantener trazabilidad.
// ════════════════════════════════════════════════════════════════════════════
db.documentos.insertMany([
  {
    _id: ObjectId(),
    finca_id: farmId1,
    nombre_original: "Certificado_Brucelosis_BOV002.pdf",
    nombre_almacenado: "f1a2b3c4_20260915_cert_brucelosis.pdf",  // Nombre sanitizado
    tamano_bytes: 245760,
    tipo_mime: "application/pdf",
    tipo_documento: "pdf",         // pdf | imagen | word | excel | texto
    // Polimorfismo de asociación
    asociacion_tipo: "bovino",     // finca | bovino | evento_reproductivo | tratamiento | plan_sanitario
    asociacion_id: bovinoId2,      // Referencia al documento asociado
    descripcion: "Certificado oficial brucelosis negativo MADR 2025",
    subido_por: ObjectId(),
    subido_en: ISODate("2026-01-15T11:00:00Z"),
    activo: true,
    eliminado_en: null,
    eliminado_por: null
  }
]);
print("✓ Colección 'documentos' creada con datos de ejemplo.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 10: logs_auditoria
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Colección de solo escritura (append-only). No se actualiza, solo se inserta.
//   - Para logs de volumen alto se puede habilitar TTL index (auto-eliminar
//     logs > 1 año) o migrar a una colección con capped collection.
// ════════════════════════════════════════════════════════════════════════════
db.logs_auditoria.insertMany([
  {
    _id: ObjectId(),
    usuario_id: ObjectId(),
    finca_id: farmId1,
    accion: "LOGIN",
    entidad: "usuarios",
    entidad_id: null,
    detalles: "Inicio de sesión exitoso desde IP 192.168.1.5",
    creado_en: ISODate("2026-06-20T05:00:00Z")
  },
  {
    _id: ObjectId(),
    usuario_id: ObjectId(),
    finca_id: farmId1,
    accion: "CREATE",
    entidad: "bovinos",
    entidad_id: bovinoId4.toString(),
    detalles: "Se registró el ternero BOV-004 'Rayo' por nacimiento.",
    creado_en: ISODate("2023-05-10T10:00:00Z")
  }
]);
print("✓ Colección 'logs_auditoria' creada.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 11: catalogos_sistema (antes: role, permission, purpose)
// ─────────────────────────────────────────────────════════════════════════════
// Decisión de diseño:
//   - Los catálogos estables (roles, permisos, propósitos) se consolidan
//     en una colección única con `tipo` como discriminador.
//   - Los permisos se EMBEBEN dentro del rol (en lugar de tabla separada)
//     porque siempre se leen juntos y son datos estáticos.
// ════════════════════════════════════════════════════════════════════════════
db.catalogos_sistema.insertMany([
  // Roles con permisos embebidos
  {
    _id: ObjectId(), tipo: "rol",
    nombre: "Administrador", descripcion: "Acceso total a todos los módulos",
    activo: true,
    permisos_por_modulo: {
      fincas:           { crear: true,  leer: true,  editar: true,  eliminar: true  },
      bovinos:          { crear: true,  leer: true,  editar: true,  eliminar: true  },
      alimentacion:     { crear: true,  leer: true,  editar: true,  eliminar: true  },
      tratamientos:     { crear: true,  leer: true,  editar: true,  eliminar: true  },
      reproduccion:     { crear: true,  leer: true,  editar: true,  eliminar: true  },
      produccion_leche: { crear: true,  leer: true,  editar: true,  eliminar: true  },
      planes_sanitarios:{ crear: true,  leer: true,  editar: true,  eliminar: true  },
      reportes:         { crear: true,  leer: true,  editar: true,  eliminar: true  },
      usuarios:         { crear: true,  leer: true,  editar: true,  eliminar: true  }
    }
  },
  {
    _id: ObjectId(), tipo: "rol",
    nombre: "Operario", descripcion: "Registro y consulta de operaciones diarias",
    activo: true,
    permisos_por_modulo: {
      fincas:           { crear: false, leer: true,  editar: false, eliminar: false },
      bovinos:          { crear: true,  leer: true,  editar: true,  eliminar: false },
      alimentacion:     { crear: true,  leer: true,  editar: false, eliminar: false },
      tratamientos:     { crear: true,  leer: true,  editar: false, eliminar: false },
      reproduccion:     { crear: true,  leer: true,  editar: false, eliminar: false },
      produccion_leche: { crear: true,  leer: true,  editar: false, eliminar: false },
      planes_sanitarios:{ crear: true,  leer: true,  editar: false, eliminar: false },
      reportes:         { crear: false, leer: true,  editar: false, eliminar: false },
      usuarios:         { crear: false, leer: false, editar: false, eliminar: false }
    }
  },
  {
    _id: ObjectId(), tipo: "rol",
    nombre: "Veterinario", descripcion: "Gestión sanitaria y reproductiva",
    activo: true,
    permisos_por_modulo: {
      fincas:           { crear: false, leer: true,  editar: false, eliminar: false },
      bovinos:          { crear: false, leer: true,  editar: true,  eliminar: false },
      alimentacion:     { crear: false, leer: true,  editar: false, eliminar: false },
      tratamientos:     { crear: true,  leer: true,  editar: true,  eliminar: true  },
      reproduccion:     { crear: true,  leer: true,  editar: true,  eliminar: true  },
      produccion_leche: { crear: false, leer: true,  editar: false, eliminar: false },
      planes_sanitarios:{ crear: true,  leer: true,  editar: true,  eliminar: true  },
      reportes:         { crear: false, leer: true,  editar: false, eliminar: false },
      usuarios:         { crear: false, leer: false, editar: false, eliminar: false }
    }
  },
  {
    _id: ObjectId(), tipo: "rol",
    nombre: "Auditor", descripcion: "Solo lectura de todos los módulos",
    activo: true,
    permisos_por_modulo: {
      fincas:           { crear: false, leer: true, editar: false, eliminar: false },
      bovinos:          { crear: false, leer: true, editar: false, eliminar: false },
      alimentacion:     { crear: false, leer: true, editar: false, eliminar: false },
      tratamientos:     { crear: false, leer: true, editar: false, eliminar: false },
      reproduccion:     { crear: false, leer: true, editar: false, eliminar: false },
      produccion_leche: { crear: false, leer: true, editar: false, eliminar: false },
      planes_sanitarios:{ crear: false, leer: true, editar: false, eliminar: false },
      reportes:         { crear: false, leer: true, editar: false, eliminar: false },
      usuarios:         { crear: false, leer: false, editar: false, eliminar: false }
    }
  },
  // Propósitos productivos
  { _id: ObjectId(), tipo: "proposito", nombre: "Cría",            descripcion: "Producción y comercialización de terneros y novillas" },
  { _id: ObjectId(), tipo: "proposito", nombre: "Levante",         descripcion: "Crecimiento y desarrollo de bovinos jóvenes" },
  { _id: ObjectId(), tipo: "proposito", nombre: "Ceba",            descripcion: "Engorde de bovinos para sacrificio" },
  { _id: ObjectId(), tipo: "proposito", nombre: "Lechería",        descripcion: "Producción de leche para consumo o industrialización" },
  { _id: ObjectId(), tipo: "proposito", nombre: "Doble propósito", descripcion: "Producción simultánea de leche y carne" },
  { _id: ObjectId(), tipo: "proposito", nombre: "Ciclo completo",  descripcion: "Cría, levante y ceba en la misma finca" },
  { _id: ObjectId(), tipo: "proposito", nombre: "Reproducción",    descripcion: "Producción de pie de cría y mejoramiento genético" }
]);
print("✓ Colección 'catalogos_sistema' creada.");

// ════════════════════════════════════════════════════════════════════════════
// COLECCIÓN 12: catalogos_ubicacion (antes: department + city)
// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño:
//   - Los municipios se EMBEBEN dentro del departamento porque siempre
//     se consultan en ese contexto (selector de ubicación) y el catálogo
//     DANE es estático (no cambia frecuentemente).
//   - Esta consolidación reduce de 2 colecciones a 1 y elimina el $lookup.
// ════════════════════════════════════════════════════════════════════════════
db.catalogos_ubicacion.insertMany([
  {
    _id: ObjectId(),
    codigo_dane: "05",
    nombre: "Antioquia",
    municipios: [
      { codigo_dane: "05001", nombre: "Medellín" },
      { codigo_dane: "05088", nombre: "Bello" },
      { codigo_dane: "05266", nombre: "Envigado" },
      { codigo_dane: "05615", nombre: "Rionegro" },
      { codigo_dane: "05308", nombre: "Itagüí" }
      // ... (se cargan los ~125 municipios de Antioquia en producción)
    ]
  },
  {
    _id: ObjectId(),
    codigo_dane: "25",
    nombre: "Cundinamarca",
    municipios: [
      { codigo_dane: "25001", nombre: "Agua de Dios" },
      { codigo_dane: "25175", nombre: "Chía" },
      { codigo_dane: "25899", nombre: "Zipaquirá" }
      // ...
    ]
  },
  {
    _id: ObjectId(),
    codigo_dane: "11",
    nombre: "Bogotá D.C.",
    municipios: [
      { codigo_dane: "11001", nombre: "Bogotá D.C." }
    ]
  }
]);
print("✓ Colección 'catalogos_ubicacion' creada.");

// ════════════════════════════════════════════════════════════════════════════
// ÍNDICES — Optimización de consultas frecuentes
// ════════════════════════════════════════════════════════════════════════════

// usuarios
db.usuarios.createIndex({ email: 1 }, { unique: true, name: "idx_usuarios_email" });
db.usuarios.createIndex({ numero_documento: 1 }, { unique: true, name: "idx_usuarios_documento" });

// fincas
db.fincas.createIndex({ "miembros.usuario_id": 1 }, { name: "idx_fincas_miembro" });
db.fincas.createIndex({ identificador: 1 }, { unique: true, name: "idx_fincas_identificador" });

// bovinos
db.bovinos.createIndex({ finca_id: 1, numero_identificacion: 1 }, { unique: true, name: "idx_bovinos_finca_ident" });
db.bovinos.createIndex({ finca_id: 1, estado: 1 }, { name: "idx_bovinos_finca_estado" });
db.bovinos.createIndex({ padre_id: 1 }, { sparse: true, name: "idx_bovinos_padre" });
db.bovinos.createIndex({ madre_id: 1 }, { sparse: true, name: "idx_bovinos_madre" });

// eventos_sanitarios — índice para calendario de alertas
db.eventos_sanitarios.createIndex(
  { finca_id: 1, proxima_aplicacion: 1, activo: 1 },
  { name: "idx_sanitarios_agenda" }
);
db.eventos_sanitarios.createIndex({ bovino_id: 1, tipo_evento: 1 }, { name: "idx_sanitarios_bovino" });

// produccion — consultas por rango de fecha y tipo
db.produccion.createIndex({ finca_id: 1, tipo_registro: 1, fecha_ordeno: -1 }, { name: "idx_produccion_tipo_fecha" });
db.produccion.createIndex({ bovino_id: 1, tipo_registro: 1 }, { sparse: true, name: "idx_produccion_bovino" });
db.produccion.createIndex({ insumo_id: 1, tipo_registro: 1 }, { sparse: true, name: "idx_produccion_insumo" });

// registros_economicos
db.registros_economicos.createIndex({ finca_id: 1, fecha_registro: -1 }, { name: "idx_economicos_finca_fecha" });
db.registros_economicos.createIndex({ finca_id: 1, tipo: 1, categoria: 1 }, { name: "idx_economicos_tipo_cat" });

// inventario — alerta de stock bajo
db.inventario.createIndex(
  { finca_id: 1, stock_actual: 1, alerta_stock_minimo: 1 },
  { name: "idx_inventario_stock" }
);

// tareas
db.tareas.createIndex({ finca_id: 1, estado: 1, fecha_limite: 1 }, { name: "idx_tareas_estado_fecha" });
db.tareas.createIndex({ asignado_a: 1, estado: 1 }, { name: "idx_tareas_asignado" });

// logs_auditoria — TTL: eliminar logs con más de 1 año automáticamente
db.logs_auditoria.createIndex({ creado_en: 1 }, { expireAfterSeconds: 31536000, name: "idx_logs_ttl" });
db.logs_auditoria.createIndex({ finca_id: 1, creado_en: -1 }, { name: "idx_logs_finca_fecha" });

print("✓ Índices creados en todas las colecciones.");

// ════════════════════════════════════════════════════════════════════════════
// CONSULTAS DE EJEMPLO — Validación del modelo
// ════════════════════════════════════════════════════════════════════════════
print("\n--- CONSULTAS DE VALIDACIÓN ---");

// 1. Bovinos activos de una finca
const activosFinca = db.bovinos.countDocuments({ finca_id: farmId1, activo: true });
print("Bovinos activos en Hacienda El Porvenir: " + activosFinca);

// 2. Alertas sanitarias próximas (próximos 30 días)
const hoy = new Date();
const en30dias = new Date(hoy.getTime() + 30 * 24 * 60 * 60 * 1000);
const alertas = db.eventos_sanitarios.countDocuments({
  tipo_evento: "plan_sanitario",
  activo: true,
  proxima_aplicacion: { $gte: hoy, $lte: en30dias }
});
print("Planes sanitarios próximos (30 días): " + alertas);

// 3. Inventario bajo mínimo
const stockBajo = db.inventario.find({
  finca_id: farmId1,
  $expr: { $lte: ["$stock_actual", "$alerta_stock_minimo"] }
}).count();
print("Insumos bajo mínimo en inventario: " + stockBajo);

// 4. Tareas pendientes
const tareasPendientes = db.tareas.countDocuments({ finca_id: farmId1, estado: "pendiente" });
print("Tareas pendientes: " + tareasPendientes);

// 5. Producción total de leche hoy
const lechehoy = db.produccion.aggregate([
  { $match: { finca_id: farmId1, tipo_registro: "produccion_leche",
    fecha_ordeno: { $gte: new Date(hoy.toDateString()) } } },
  { $group: { _id: null, total_litros: { $sum: "$cantidad_litros" } } }
]).toArray();
print("Litros de leche registrados hoy: " + (lechehoy[0]?.total_litros || 0));

print("\n✅ Script de BoviTrack MongoDB ejecutado correctamente.");
print("   Base de datos: bovitrack_nosql");
print("   Colecciones: 12 (8 operacionales + 2 catálogos + logs + documentos)");
print("   Registros de ejemplo insertados en todas las colecciones.");
