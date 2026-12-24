Bots personales para Paseo. Cada bot tiene sus propias instrucciones permanentes, proveedor y modelo, memoria, rutinas, habilidades y herramientas, y conversa en su propio espacio de trabajo en segundo plano, aparte de la barra lateral de programación. Las conversaciones actuales siguen disponibles en Bots; los espacios de trabajo visibles más antiguos conservan su visibilidad original. Empieza un bot en blanco, desde un rol como Clasificación de correo o Investigador, o pide a un bot que configure uno por ti.

## Qué tiene un bot

- Identidad y alma: un nombre, un avatar, una voz y las instrucciones permanentes que sigue en cada conversación.
- Memoria: un MEMORY.md que el bot actualiza a medida que aprende, archivos por tema y un registro diario de sus conversaciones. La configuración muestra el presupuesto de conversación de 200 líneas/24 KB, protege las ediciones frente a cambios más nuevos y te permite deshacer los cambios registrados.
- Rutinas: prompts que se ejecutan en un horario, como cada día entre semana a las 9:00, en un intervalo fijo o cuando se llama su webhook desde esta computadora. Los resultados se pueden reunir en una sola conversación. Revisa el historial de ejecuciones, ejecuta una rutina ahora o detén una ejecución activa desde la configuración, o pide al bot que lo haga.
- Equipos: bots agrupados bajo un jefe de gabinete que recibe tus solicitudes y reparte partes del trabajo a los demás.
- Habilidades y herramientas: una biblioteca de habilidades y servidores MCP, activados por bot. Las habilidades se pueden importar desde GitHub y los servidores MCP desde Claude Code, Claude Desktop o Cursor. Envía /learn después de una tarea y el bot escribe como una habilidad lo que funcionó.
- Aplicaciones conectadas: Gmail, Slack, Notion y otras aplicaciones del catálogo de Composio, con varias cuentas con nombre por aplicación y límites por bot sobre qué herramientas puede usar.
- Herramientas de Paseo: los bots pueden iniciar otros agentes, abrir espacios de trabajo y terminales, crear horarios y usar el navegador.
- Conversación interactiva: borradores editables, tarjetas de confirmación, opciones y formularios devuelven las respuestas a la conversación original. Los pasos de herramientas completados se pliegan juntos, los resultados de búsqueda muestran tarjetas de fuente y las tarjetas de traspaso muestran el avance de otro bot con un enlace a su conversación. Cita mensajes en una respuesta o guárdalos para después.
- Avatares: los bots nuevos reciben una mancha de color; puedes cambiar al generador integrado Sprout, Gem, Jelly, Visor, Patch, Pixel, Modern u Orbital y personalizar su semilla y su paleta, usar una URL de imagen o subir una imagen en clientes web. No necesitas un servicio de imágenes ni una clave de API.
- Conversaciones: cambia el nombre de las conversaciones a mano o con el cambio automático de nombre (un extracto corto de la conversación va al modelo ligero o a la CLI local que elijas), fíjalas y recibe una notificación de Paseo cuando termine una respuesta en una conversación que no estás leyendo (por bot: conversaciones, conversaciones y rutinas, o desactivado). Las conversaciones viven en un espacio de trabajo en segundo plano por defecto, o en uno visible que Paseo también lista.
- Interfaz generativa: las tarjetas de interfaz del complemento genui se muestran en las conversaciones con bots.
- Idiomas: la interfaz sigue el idioma de la aplicación de Paseo, con chino simplificado, coreano y español incluidos.
- Navegación: una entrada Bots en la barra lateral de Paseo y una fila con avatar y estado por cada bot que fijes allí, con búsqueda y bots fijados dentro de la lista de Bots. Las opciones de la lista de bots incluyen Gestionar rutinas. Bot nuevo guarda los valores predeterminados y los ajustes predefinidos, Mapa del equipo importa y exporta archivos de equipo, y Habilidades y herramientas guarda la biblioteca compartida y las aplicaciones.

## Configuración

Requiere Paseo 0.18.0 o posterior. Los bots se ejecutan en los proveedores de agentes ya configurados en el host, como Claude Code o Codex. Las rutinas programadas se ejecutan mientras el daemon está en marcha, aunque la aplicación esté cerrada, y admiten zonas horarias explícitas.

Para las aplicaciones conectadas, abre Habilidades y herramientas en la pantalla de Bots e inicia sesión en Composio en tu navegador. Bots usa tu proyecto personal de Composio y sus conexiones de aplicaciones. Las credenciales quedan en el host de Paseo: los bots llegan a Composio por un relevo local que solo permite las aplicaciones y herramientas que activaste para cada bot.

Los servidores MCP remotos admiten el inicio de sesión OAuth en el navegador, la renovación automática de tokens y credenciales de cliente prerregistradas opcionales. Elige OAuth en el ajuste de Autenticación del servidor y luego Conectar. Las puertas de enlace MCP autoalojadas, como Executor, se añaden igual. Las credenciales quedan en este host; Desconectar las quita y bloquea la conexión. Una URL completa de retorno puede terminar el inicio de sesión cuando el navegador está en otro dispositivo.

## Datos y permisos

La configuración de los bots, la memoria, los registros, las habilidades y las definiciones de servidores MCP se guardan en el host de Paseo. Las instrucciones, la memoria, los prompts y los resultados de herramientas de un bot van al proveedor de agentes en el que se ejecuta, y las llamadas a herramientas de aplicaciones van a Composio. Un bot puede crear, editar y eliminar bots, equipos, rutinas, habilidades y servidores MCP una vez que apliques los cambios que propone. Los comandos de shell que permitiste para un bot se ejecutan de nuevo en la misma carpeta sin preguntar.

Los avatares integrados se generan en local.
