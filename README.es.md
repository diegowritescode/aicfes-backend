<div align="center">

# AICFES — la API

**Un modelo devuelve prosa. Un examen no se puede construir con prosa.**

Todo lo que hay entre esos dos puntos es este servicio.

[![CI](https://github.com/diegowritescode/aicfes-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/diegowritescode/aicfes-backend/actions/workflows/ci.yml)
[![En vivo](https://img.shields.io/badge/en%20vivo-aicfes.deviego.xyz-5643cf)](https://aicfes.deviego.xyz)
[![Pruebas](https://img.shields.io/badge/pruebas-460-7a69ec)](src/)
[![Decisiones](https://img.shields.io/badge/registros%20de%20decisi%C3%B3n-37-34d399)](docs/adr)
[![Licencia](https://img.shields.io/badge/licencia-propietaria-555)](LICENSE)

[**En vivo**](https://aicfes.deviego.xyz) ·
[Cliente web y Android](https://github.com/diegowritescode/aicfes-frontend) ·
[Arquitectura](docs/ARQUITECTURA.md) ·
[Decisiones](docs/adr) ·
[Read in English](README.md)

</div>

---

Una API que genera ítems del Saber 11 con un modelo de lenguaje, y rechaza
los que el modelo hace mal.

Lo interesante no es la generación. Es la frontera. Generar es una
petición; decidir qué pasa es el producto.

- **Stack** — NestJS · TypeScript · PostgreSQL · Prisma · pgvector · Zod · OpenAI
- **Tamaño** — 17.355 líneas de TypeScript, 460 pruebas, 25 tablas, 37 ADRs
- **Estado** — en producción en [aicfes.deviego.xyz](https://aicfes.deviego.xyz)

## El problema

Un ítem del ICFES no es texto libre. Tiene un contexto, un enunciado,
cuatro opciones, exactamente una correcta, una justificación, y
distractores que tienen que estar mal *de la forma en que esa área
espera*: un distractor de matemáticas es un error aritmético plausible,
uno de lectura es una mala lectura plausible.

Un modelo de lenguaje devuelve con gusto cuatro opciones donde dos son
correctas, o un distractor que es otra respuesta correcta escrita distinto.
Pedírselo con más amabilidad no lo arregla. Revisar su salida sí.

## Cómo funciona la frontera

Tres capas, cada una responde a una forma en que el modelo falla.

```mermaid
flowchart TB
    R["Petición: área, dificultad"] --> G["El modelo genera<br/>bajo un JSON Schema estricto"]
    G --> S{"La forma"}
    S -->|malformado| X1["Rechazado<br/>se guarda la salida cruda"]
    S -->|válido| V["El verificador lo resuelve otra vez<br/>sin la respuesta,<br/>sin la justificación<br/>y sin las explicaciones"]
    V --> C{"¿Mismo veredicto?<br/>¿Sin ambigüedad?<br/>¿Con confianza?"}
    C -->|no| X2["Rechazado<br/>se guarda la salida cruda"]
    C -->|sí| H{"¿Ya existía?<br/>hash, luego distancia<br/>cosenoidal en pgvector"}
    H -->|repetido| X3["Rechazado"]
    H -->|nuevo| B[("Banco<br/>se sirve otra vez,<br/>el menos usado primero")]
```

**La forma** la maneja la API. La petición lleva un JSON Schema en modo
estricto, así que la generación queda restringida a la estructura del ítem:
un bloque de markdown, prosa alrededor del objeto o un campo faltante no
pueden volver.

**La corrección** se revisa resolviendo el ítem una segunda vez. El
verificador ve el enunciado y las opciones, pero no la respuesta, ni la
justificación, ni las explicaciones. Un ítem se rechaza cuando el veredicto
no coincide, cuando el verificador lo reporta ambiguo o con varias
correctas, o cuando acierta pero sin confianza. Esto es lo que atrapa un
ítem que afirma que 2+2=5 con esa opción marcada como correcta: pasa cada
revisión estructural, porque sí es consistente consigo mismo.

**La repetición** se atrapa dos veces: un hash del enunciado normalizado
atrapa un repetido exacto sin costo, y la distancia cosenoidal sobre
embeddings de pgvector atrapa uno reescrito. Los números sobreviven la
normalización, porque tres manzanas y cuatro manzanas son ítems distintos.

Los ítems verificados se guardan en un banco y se vuelven a servir, el
menos usado primero. Lo que el modelo produjo se guarda en cualquier caso:
una generación rechazada conserva su salida cruda y un `ParseStatus`, así
que un fallo se puede leer en vez de adivinar.

## Figuras

Mucho del examen no se puede preguntar solo con texto: un ángulo necesita
su triángulo, una pregunta de lectura necesita su gráfica. Las figuras se
dibujan a partir de parámetros, no se generan: una plantilla es una función
que toma los números de la pregunta y devuelve el SVG.

El modelo nombra una plantilla y entrega valores; nunca dibuja. Un modelo
de imágenes al que le pides un diagrama pone el número equivocado del lado
equivocado, lo que hace la pregunta inválida, no fea.

Seis plantillas, en el orden en que los cuadernillos oficiales las usan:
triángulo rectángulo, gráfica de barras, tabla de datos, gráfica de líneas,
plano cartesiano y montaje experimental. Cada una no cuesta nada, pesa de 1
a 4 KB, y produce su propio texto alternativo con los mismos valores.

Se guarda la especificación, no la imagen, así que corregir una plantilla
corrige todos los ítems que la usan.

## Qué más sirve

La frontera del ítem es la parte difícil, pero no es toda la API. El mismo
servicio sostiene todo lo que muestran los clientes:

| Módulo | De qué responde |
|---|---|
| `items` | generación, verificación, el banco, y el LRU que sirve desde él |
| `figuras` | las seis plantillas SVG paramétricas |
| `simulacro` | simulacros con los pesos del examen real, escalados al tiempo disponible |
| `duelos` | duelos uno a uno y contrarreloj, con los 64 segundos por pregunta del examen real |
| `push` | Web Push: una suscripción por navegador, cuatro preferencias y el programador |
| `informe` | el informe semanal: el modelo redacta la prosa, la API calcula cada número |
| `dashboard` | progreso, rachas y el plan del área más floja, por SSE con respaldo de polling |
| `tutoria` | las explicaciones después de una respuesta equivocada |
| `calidad` | moderación: las denuncias de los estudiantes y la cola de revisión |
| `auth` | tokens JWT con cookie de refresco, y las reglas de privacidad del grafo de amigos |

Dos reglas valen para todos. **El modelo escribe prosa, nunca números**: el
informe semanal lee cifras que calculó la API, porque un modelo al que le
pides sumar una columna se equivoca con confianza. Y **lo que un menor
puede ver de otro menor es opt-in**, que es la razón por la que el grafo de
amigos tiene su propio módulo de privacidad en vez de una bandera en una
fila.

## Simulacros

Un simulacro refleja un Saber 11 real —cinco áreas con los pesos
oficiales, en dos sesiones de cuatro horas y media— escalado al tiempo que
tenga el estudiante. El escalado devuelve el residuo del redondeo, así que
las partes suman el total.

Las preguntas salen del banco, así que empezar un simulacro es una consulta
y no decenas de peticiones al modelo. La calificación reporta el acierto
por área, la más floja primero, y las áreas bajo 70% se vuelven el plan de
estudio.

## En números

- **460 pruebas**, incluyendo el normalizador —que decide qué cuenta como
  salida del modelo— y las cuentas del tablero, que deciden qué se le dice
  a un estudiante sobre su progreso.
- **37 registros de decisión** en [`docs/adr`](docs/adr), cada uno con su
  contexto, las alternativas rechazadas y con qué se queda uno viviendo.
- **25 tablas y sus migraciones**, verificadas en CI para construir el
  esquema desde cero sin desviarse de `schema.prisma`.
- **6 plantillas SVG paramétricas** para las figuras: de 1 a 4 KB cada una,
  y cada una produce su propio texto alternativo con los mismos valores.
- **17.355 líneas** de TypeScript en 16 módulos.
- **2 jobs de CI**: verify e image, en cada pull request.

## Tecnología

![NestJS](https://img.shields.io/badge/NestJS_10-E0234E?style=flat-square&logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white)
![pgvector](https://img.shields.io/badge/pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?style=flat-square&logo=zod&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-412991?style=flat-square&logo=openai&logoColor=white)
![Web Push](https://img.shields.io/badge/Web_Push-FF6F00?style=flat-square&logo=googlechrome&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)
![Traefik](https://img.shields.io/badge/Traefik-24A1C1?style=flat-square&logo=traefikproxy&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white)

## Correrlo

```bash
cp .env.example .env     # pon OPENAI_API_KEY y JWT_SECRET
docker compose -f deploy/compose.yml up -d
```

O contra una base de datos local:

```bash
npm ci
npx prisma migrate deploy
npm run start:dev
```

La API se documenta a sí misma en `/api/docs`.

## Pruebas

```bash
npm test                 # 460 pruebas
```

CI además verifica que las migraciones construyen el esquema desde cero y
que nada se ha desviado de `schema.prisma`. Ese hueco se escapó una vez
—nueve tablas vivían en el esquema y en ninguna migración, así que una base
de datos limpia no podía autenticar a nadie— y esa revisión es lo que evita
que se escape dos veces.

## Despliegue

Las imágenes se compilan una vez en CI y se despliegan por SHA del commit.
Postgres se queda en una red interna y nunca se publica. El contenedor de
la API corre en solo lectura con todas las capacidades quitadas, y Traefik
termina el TLS.

## Documentación

[`docs/`](docs/README.md) es el índice. Las cuatro páginas que vale la pena
conocer:

| Página | Qué responde |
|---|---|
| [Arquitectura](docs/ARQUITECTURA.md) | cómo está construido esto, con diagramas |
| [Modelo de datos](docs/MODELO-DE-DATOS.md) | las 25 tablas y sus relaciones |
| [Infraestructura](docs/INFRAESTRUCTURA.md) | el servidor, las variables de entorno, el runbook |
| [Visión de producto](docs/VISION_PRODUCTO.md) | hacia dónde va esto y por qué |

## Decisiones

Escritas como ADRs en [`docs/adr`](docs/adr): cuál era el problema, qué
alternativas se rechazaron, y con qué quedamos viviendo. No se editan
cuando algo cambia: uno nuevo reemplaza al viejo, porque el valor está en
saber qué se pensaba en ese momento.

## Licencia

**Todos los derechos reservados.** Ver [LICENSE](LICENSE). El código se
publica para que se pueda leer y revisar; no se publica para reutilizarlo.
AICFES es un producto en operación con estudiantes reales.
