// Vocabulario genérico de arte popular peruano para el generador sintético.
// No proviene del Excel del museo: son términos de dominio público y combinaciones al azar.
// Los nombres de personas se arman combinando nombres y apellidos frecuentes al azar.

export const TIPOS_BASE = [
  "Retablo", "Mate burilado", "Máscara", "Toro de Pucará", "Iglesia de Quinua", "Cruz de camino",
  "Manta", "Poncho", "Chumpi", "Chullo", "Lliclla", "Tapiz", "Faja", "Muñeca", "Juguete",
  "Vasija", "Cántaro", "Plato", "Olla", "Botija", "Huaco", "Silbato", "Ekeko", "Sirena",
  "Imagen religiosa", "Nacimiento", "Caja de imaginero", "Baúl", "Espejo", "Marco",
  "Instrumento musical", "Charango", "Quena", "Zampoña", "Tambor", "Arpa",
  "Joya", "Tupu", "Prendedor", "Arete", "Sombrero", "Calabaza pirograbada", "Piedra de Huamanga",
];

export const TIPO_CALIFICADORES = ["", " miniatura", " ceremonial", " decorativo", " utilitario", " festivo"];

export const MOTIVOS = [
  "San Marcos", "la Virgen de la Candelaria", "Santiago Apóstol", "la cosecha", "la herranza", "la fiesta patronal",
  "músicos", "danzantes de tijeras", "llamas", "aves", "flores", "el carnaval", "la Natividad", "la pasión",
  "escenas costumbristas", "el mercado", "la siembra", "motivos geométricos", "el cóndor", "el puma",
  "la procesión", "la corrida de toros", "la pelea de gallos", "el Inti Raymi", "la vida campesina",
];

export const MATERIALES = [
  "madera", "madera de cedro", "madera de aliso", "arcilla", "arcilla cocida", "pasta de papa", "yeso",
  "lana de oveja", "lana de alpaca", "algodón", "hilo de seda", "plata", "plata repujada", "hojalata",
  "cuero", "calabaza", "piedra de Huamanga", "alabastro", "vidrio", "pan de oro", "pigmentos naturales",
  "pintura acrílica", "pintura al temple", "papel", "cartón", "carrizo", "totora", "paja", "cerámica vidriada",
];

export const LUGARES = [
  "Ayacucho", "Huamanga", "Quinua", "Huanta", "Cusco", "Pisac", "Chinchero", "Puno", "Juliaca", "Pucará",
  "Arequipa", "Cajamarca", "Huancayo", "Cochas Chico", "San Jerónimo de Tunán", "Sarhua", "Lima", "Piura",
  "Chulucanas", "Catacaos", "Iquitos", "Pucallpa", "Huancavelica", "Abancay", "Andahuaylas", "Tarma",
  "Huánuco", "Trujillo", "Lambayeque", "Ica", "Moquegua", "Tacna", "Chachapoyas", "Moyobamba",
];
export const PAISES = [["Perú", "América"], ["Bolivia", "América"], ["Ecuador", "América"], ["México", "América"], ["Guatemala", "América"]];

export const EPOCAS = [
  "Siglo XX", "Siglo XIX", "Siglo XXI", "Contemporáneo", "Republicano", "Colonial", "Siglo XX (1950-1960)",
  "Siglo XX (1970-1980)", "Siglo XVIII", "Fines del siglo XIX", "Inicios del siglo XX",
];

export const TECNICAS = [
  "tallado", "modelado", "torneado", "pintado a mano", "burilado", "pirograbado", "tejido en telar de cintura",
  "tejido en telar de pedal", "bordado", "repujado", "fundido", "calado", "policromado", "dorado", "esgrafiado",
  "moldeado", "ensamblado", "teñido con tintes naturales", "trenzado", "anudado", "vidriado", "bruñido",
];

export const CONSERVACION = ["Bueno", "Regular", "Malo"];
export const CONSERVACION_EXTRA = ["", " con faltantes", " con fisuras", " con suciedad superficial", " con desprendimientos", " con manchas"];
export const INTEGRIDAD = ["Completo", "Incompleto", "Fragmentado", "Completo con faltantes", "Restaurado", "Intervenido", "Desarmado", "Por verificar"];
export const DETERIOROS = [
  "presenta fisuras en la base", "desprendimiento de capa pictórica", "faltante en el borde superior",
  "suciedad superficial generalizada", "manchas de humedad", "ataque de insectos xilófagos",
  "deformación por presión", "pérdida de color por exposición a la luz", "rotura recompuesta con adhesivo",
  "hilos sueltos en el borde", "oxidación en elementos metálicos", "abrasión en zonas salientes",
];
export const TRATAMIENTOS = [
  "Limpieza superficial", "Consolidación de capa pictórica", "Desinsectación", "Limpieza en seco",
  "Reintegración cromática", "Unión de fragmentos", "Estabilización", "Embalaje de conservación",
];

export const ADQUISICION = ["Donación", "Compra", "Transferencia", "Comodato"];

export const NOMBRES = [
  "José", "María", "Juan", "Rosa", "Luis", "Carmen", "Pedro", "Ana", "Jorge", "Julia", "Carlos", "Teresa",
  "Víctor", "Elena", "Manuel", "Gloria", "Mario", "Isabel", "Raúl", "Lucía", "Félix", "Norma", "Hugo", "Silvia",
];
export const APELLIDOS = [
  "Quispe", "Mamani", "Huamán", "Flores", "Condori", "Rojas", "Sánchez", "García", "Ramos", "Torres",
  "Chávez", "Mendoza", "Vargas", "Castillo", "Gutiérrez", "Paredes", "Ccahuana", "Huallpa", "Apaza", "Ticona",
  "Pari", "Yupanqui", "Villanueva", "Salazar",
];

export const CONECTORES = [
  "Se observa", "Presenta", "La pieza muestra", "Destaca", "En la parte frontal se aprecia", "En el reverso lleva",
  "Lleva", "Incluye", "Está compuesta por", "Se representa",
];
export const FRASES = [
  "una composición en dos niveles", "figuras humanas con vestimenta tradicional", "decoración floral en colores vivos",
  "un marco con motivos geométricos", "inscripciones en la base", "una escena de la vida cotidiana",
  "personajes de una fiesta patronal", "animales de la puna", "un fondo pintado en tonos ocres",
  "bordes con aplicaciones de colores", "una cartela con texto", "un remate en forma de cruz",
  "asas laterales", "una tapa con figura zoomorfa", "franjas horizontales alternadas",
];
