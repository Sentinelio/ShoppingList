# HANDOFF — BabelCart (ShoppingList)

Updated 2026-12-26. Branch `claude/polyglot-shopping-cart-doquB` (also the main branch).
Deadline for the mobile redesign: 2026-11-08.

## Estado 2026-12-26 (v1.06)
Publicado (servidor con migración 1792540018 y app; copia previa `Copias\pb_data-20261226-130557`, recuentos iguales).
- Tutorial con foco (`src/components/ui/Tour.tsx`, `src/lib/tour.ts`, marcas `data-tour`), opciones del producto compartidas por ficha y Tienda
  (`ProductOptions.tsx`), pestaña Habituales (No hay + sugerencias + `TopProducts.tsx`), animación al marcar (`src/lib/onScreen.ts`),
  tamaño de letra con barra y ajuste de «sitio de escritorio» en móvil (`src/lib/textSize.ts`), historial por días (`ProductHistory.tsx`).
- Precios en mi moneda: el servidor guarda el cambio de cada día (NBP; `pb_hooks/lib/rates.js`, exige User-Agent); cada precio lleva `rate_day`, que no cambia.
- Pruebas: `Pruebas\ui\todas.sh` (`cambios-test.mjs` es el nuevo), `Pruebas\audit15\nbp-real.mjs` (cambio real sobre copia).
- Sin verificar en el móvil de Manu: Fold cerrado y modo claro en Samsung Internet.

## Estado 2026-12-26 (v1.07, solo app)
- QR: `src/components/ui/QrScanner.tsx` (jsqr, en el móvil), desde Compartir y Unirse. Prueba con cámara falsa: `Pruebas/ui/qr-test.mjs`.
- Tienda: «Mostrar en la tienda» llena la pantalla (`FullScreen` en `StoreTab.tsx`); «Lo tengo» pasó a Más opciones.
- Fotos: «Ver fotos» avisa y abre Google Imágenes (nombre + marca). Manu quitó la vista dentro de la app (Wikipedia no acertaba): no volver a ponerla.

## Estado 2026-12-26 (v1.08, servidor y app)
- «Estoy comprando»: colección `shopping` (migración 1792540019, aditiva; `pb_hooks/babelcart_shopping.pb.js` pone las horas y la caducidad de 3 h),
  `src/hooks/useShopping.ts` (funciona sin red), `ShoppingQuestion.tsx`; franja, aviso y «Nuevo / Visto por» en `ListDetailPage.tsx`, etiqueta en `ListsPage.tsx`.
  Solo pregunta en listas compartidas con algo por comprar, y no repite en 30 min. Lo nuevo sale de comparar `created_at` con `started_at` y `seen_at`.
- Precios del producto: una línea; al tocar, cuándo, mi moneda, quién, Editar y Eliminar (`ItemDetail.tsx`).
- Pruebas: `Pruebas/ui/comprando-test.mjs`, `Pruebas/copia-real.mjs` (migraciones y test:pb sobre copia de los datos reales).
- Ubicación/tienda: aún no (Manu). Google Maps descartado como fuente (no deja guardar nombres); propuesta OpenStreetMap.

## Estado 2026-12-26 (v1.09, servidor y app)
- Migración 1792540020 (aditiva): `items.substitute/substitute_tr/claimed_by/claimed_at`, `purchases.substitute/substitute_tr`, colección `aisles` (personal).
- «Yo me encargo»: `pb_hooks/babelcart_claims.pb.js` + `lib/claims.js` (solo uno mismo, el primero se lo queda, 24 h con el reloj del servidor); fondo en `ItemRow.tsx`.
- «Si no hay, lleva…»: campo en Editar (`ItemDetail.tsx`), aviso con «Me lo llevo» en `ListDetailPage.tsx`; vuelve con el producto (`babelcart_product_memory.pb.js`).
- Pasillos: `src/hooks/useAisles.ts` (funciona sin red), `AisleSheet.tsx`, en el menú ⋮.
- Idiomas: de/fr/pt/nl completos en `src/data/ui/*.ts` (`src/data/uiPacks.ts` los carga antes de pintar). Un texto nuevo exige línea en los 7; comprobar con `node Pruebas/idiomas.mjs`.
- Pruebas: `Pruebas/ui/pasillos-test.mjs` (7 idiomas). Siguiente: cuentas y alergias (MEJORAS.md, apartado 6).

**Todo lo pendiente está en `MEJORAS.md`** (raíz del proyecto, no versionado; copia nocturna en J:). Léelo al empezar y
actualízalo al terminar cada cosa. Las listas de pendientes de más abajo son antiguas.

## Estado 2026-12-26 (v1.10, servidor y app): recetas
- Migración 1792540021 (aditiva): colección `recipes` (solo la escribe el servidor) e `items.recipes` (qué parte pide cada receta).
- Servidor: `pb_hooks/babelcart_recipes.pb.js` + `lib/recipes.js` (leer la página, sumar primero y redondear después, quitar solo lo suyo, cambios a mano y comprados).
- App: `RecipesSheet.tsx` (⋮ → Recetas, pegar un enlace en Añadir, o Compartir → BabelCart en Android con `sharedRecipe.ts`), `src/lib/recipe.ts` y
  `recipeWords.ts` (leer ingredientes por reglas en los 7 idiomas). Lo que no se puede sumar sale aparte: `amountOf` en `i18n.ts`.
- Reconoce el 92, 90 y 79 % de tres muestras de recetas reales (la última, nunca vista); lo demás se añade con su nombre y se corrige antes.
- Sitios que rechazan al servidor (przepisy.pl): se pegan los ingredientes.
- Página «Recetas» de cada producto (`ProductRecipes.tsx`): ahora (parte de cada una y lo aparte) y otras veces (`purchases.recipes`, desde la v1.10).
- Pruebas: `Pruebas/ui/recetas-test.mjs`, sección Recipes de `pocketbase/tests/run.mjs`, `Pruebas/recetas/` (muestras y medidas).
- Sin verificar: compartir desde un Android real; textos de, fr, pt, nl por un nativo.

## Estado 2026-12-30 (v1.21, servidor y app): precio medio en Polonia
- Colección `official_prices` (migración 0026, solo la lee y escribe el servidor), `pb_hooks/lib/official_prices.js`: 21 alimentos de GUS y a qué productos nuestros corresponden (solo los que son claramente lo mismo). Cita obligatoria de la fuente: desde v1.22 no va en la tarjeta (Manu no la quiere ahí), sino junto a la versión, al pie de «Mis listas» (`ListsPage.tsx`). No quitarla de ahí.
- Se consulta una vez al día a las 10:10 UTC (cron `babelcart_official_prices`); si la tabla está vacía, tres veces por hora.
- En la app, `Average` en `StorePrices.tsx`, solo en listas de Polonia. Pruebas: `Pruebas/media-real.mjs` (lectura real sobre copia) y `Pruebas/ui/compartidos-test.mjs`.

## Estado 2026-12-30 (v1.20, servidor y app): precios compartidos entre todos
- Ruta `/api/babelcart/prices` (`lib/shared_prices.js`, migración 0025): de mis listas, todo; del resto, solo precios de ticket del mismo país, por kilo o unidad, con el día y sin decir de quién son. En la app, `StorePrices.tsx` y `src/lib/sharedPrices.ts` (precio central de los últimos 60 días por tienda).
- Pruebas: `Pruebas/ui/compartidos-test.mjs` y las del servidor.
- v1.19: el calendario y «Todas mis listas» solo enseñan las listas a las que pertenece el perfil. Comprobarlo con cada perfil: `Pruebas/quien-ve.mjs`.

## Estado 2026-12-29 (v1.18, servidor y app)
- `purchases` gana `receipt`, `store` y `lines`: una compra por producto y ticket, con cada línea y su nombre («queso»: gouda, camembert…). Las escribe el servidor al guardarse cada `receipt_items` (`addReceiptLine` en `lib/purchases.js`). La migración 0024 completa los tickets ya guardados y corrige su hora.
- Todo lo que guarda una compra va en transacción: si no, dos líneas a la vez se pisan.
- Calendario: `#/calendar[/mes o día[/ticket]]`, `CalendarPage.tsx` y `src/lib/calendar.ts`. Pruebas: `Pruebas/ui/calendario-test.mjs` y `Pruebas/lineas-copia.mjs` (la migración sobre una copia fresca).

## Estado 2026-12-29 (v1.17, solo app)
- En los precios de un producto comprado va primero lo pagado; debajo, el peso y el precio por kilo. Los precios de estantería siguen con el kilo primero.
- La hora del ticket se guarda como hora local del móvil (`receiptApply.ts`); antes salía una hora tarde en Polonia.

## Estado 2026-12-29 (v1.16, solo app)
- «Mostrar sin pregunta» enseña también el dibujo o la foto y la traducción.
- Editar un producto ya no tiene botón de guardar: todo se guarda solo (el nombre, al salir de su campo) y abajo dice «✓ Guardado».

## Estado 2026-12-29 (v1.15, solo app): una sola pantalla de producto
- Tocar un producto abre Tienda en él: `#/list/L/item/I`; sus pantallas, encima: `…/item/I/edit|price|comm|trans|hist|recipes|del` (`src/lib/router.ts`). `StoreTab.tsx` es la pantalla, `ProductMenu.tsx` los tres puntos (por grupos) e `ItemDetail.tsx` solo las pantallas del producto.
- «Mostrar en la tienda» pregunta primero con qué frase, o sin ninguna; en el mismo idioma, directo. Los tres puntos de la lista ya no salen en Tienda.
- Si el producto no está en la copia del móvil se espera al servidor (`asked` en `useList.ts`) antes de volver a la lista.
- Prueba: `Pruebas/ui/producto-test.mjs`.

## Estado 2026-12-29 (v1.13, solo app): habituales
- «Lo más comprado» enseña 5; «5 al azar» saca otros 5 del top 100 (sin los que ya están en la lista ni los que se ven), desde 20 productos. `src/components/list/TopProducts.tsx`; prueba `Pruebas/ui/habituales-test.mjs`.
- Siguiente: precios compartidos. Reglas aprobadas; boceto en `Pruebas/bocetos-precios/`, a la espera del visto bueno de Manu. Precios iniciales: ver `MEJORAS.md`.

## Estado 2026-12-29 (v1.12, servidor y app): precio por kilo y por unidad
- Migración 1792540023 (aditiva): `item_prices.qty/unit/unit_price/bought_at` = de cuánto es `price_value`. Rellena los precios que ya venían de tickets. `bought_at` solo lo llevan los de ticket.
- `src/lib/unitPrice.ts` (`perUnit`, `comparePrices`) y `setPrice` en `pb_hooks/lib/purchases.js` hacen la misma cuenta: cambiar las dos a la vez. Solo se comparan kilos con kilos, unidades con unidades.
- Un precio a mano «por kilo» se multiplica por lo comprado; el de un ticket es lo pagado y no lo pisa el precio de otra tienda.
- «Compras y precios» es una sola pantalla (compras arriba, tiendas debajo), sin «Todas mis listas» (pedido por Manu).
- Prueba: `Pruebas/ui/precios-test.mjs` (7 idiomas). Siguiente: lector de tickets sin IA y precios compartidos (`Pruebas/tickets/DISENO.md`, MEJORAS.md).

## Estado 2026-12-26 (v1.11, servidor y app): cuentas entre compañeros
- Migración 1792540022 (aditiva): `lists.split_costs`, `items.for_users`, `purchases.for_users/expense`, colecciones `expenses` y `debt_payments` (cerradas: solo por las rutas del servidor).
- Servidor: `pb_hooks/babelcart_accounts.pb.js` + `lib/accounts.js` (`/api/babelcart/accounts/` view, open, save, delete, settle, unsettle). Céntimos enteros; el céntimo que no se puede repartir lo paga quien pagó; cada moneda aparte; los saldos se suman siempre de las compras y los pagos.
- Decisiones de Manu: se activa por lista y solo el dueño; cada uno ve solo lo suyo; solo quien cobra marca «pagado» (quien debe, solo si el otro ya no está); solo quien apuntó una compra la corrige; «Para…» en la misma línea que el producto.
- App: `src/components/accounts/` (WhoSheet, SplitSheet, AccountsSheet), `src/lib/accounts.ts` (`shareOut` es la misma cuenta que la del servidor: cambiar las dos a la vez). Un producto «para alguien» no se junta con los de las recetas.
- Pruebas: `Pruebas/ui/cuentas-test.mjs` (7 idiomas). Siguiente: alergias (MEJORAS.md).

## Auditoría 2026-12-25
Listado completo, con fichero y línea: `Pruebas\audit3\INFORME.md` (no versionado: este repo es público, no copiar
aquí los detalles de seguridad). Orden acordado pendiente de Manu.
- 2026-12-25, corregido, probado y publicado (servidor + app; copia Copias\pb_data-20261225-170534): limpieza de fotos (`pb_hooks/lib/photos.js`),
  `/translate` cortado (`lib/claude.js`, `src/lib/translate.ts`), foto en grande al tocarla (`ZoomablePhoto.tsx`) y copia
  previa automática en `deploy-server.ps1`. Pruebas: `Pruebas\audit3\fix-test.mjs`, test:pb 93/93, tsc, eslint.
- PUBLICADO 2026-12-25 (copia previa `Copias\pb_data-20261225-204401`, recuentos iguales): revisión de fotos + arreglos de la auditoría 1
  (`Pruebas\audit4\INFORME.md`) + cuentas recuperables (`src/lib/savedAccounts.ts`) + invitaciones + aviso y vuelta atrás
  cuando un cambio no se guarda + migraciones 1792540014, 15 y 16 (sin tocar registros, probadas en copia). Pruebas en
  `Pruebas\ui\` (`account-test.mjs`, `audit1-test.mjs`, `audit2-test.mjs`, `detail-test.mjs`, `pb-test.mjs` = test:pb 102/102) y
  `Pruebas\fotos-peso\review-test.mjs`. Auditoría 2 hecha y arreglada (`Pruebas\audit5\INFORME.md`).
- PUBLICADO 2026-12-26 (commit b36837e, copia previa `Copias\pb_data-20261226-010924`, recuentos iguales, paquetes importados): productos sin IA de pago. `src/lib/translate.ts` busca en el diccionario del móvil
  (`suggestRank.ts`: plurales, otros nombres, erratas); lo que falta se añade tal cual y va a `pending_products`
  (`pb_hooks/lib/pending.js`, `babelcart_pending.pb.js`, migración aditiva 1792540017, Admin → Untranslated). `/translate` queda
  solo para el admin. Paquetes de productos en `Paquetes/` (`hacer.mjs` pasa el .txt a .json). Pruebas: test:pb 107/107,
  `Pruebas\ui\pending-test.mjs`, check:suggest `--every 25`. Paquetes importados con `scripts/import-pack.mjs`,
  en este orden: 1) `Paquetes/2026-12-25-correcciones.json` con Overwrite, 2) `Paquetes/2026-12-25-basicos.json` con Merge.
- PUBLICADO 2026-12-26: marcar con «Comprado · Deshacer», aviso de producto repetido, cantidad con − + (`QuantityField.tsx`);
  inicio con dos botones, lista vacía con + grande, claro/oscuro/como el móvil por persona (`themeStore.ts`, en el dispositivo);
  «Ver fotos» dentro de la app (`productPhotos.ts`, `ProductPhotos.tsx`: Wikipedia y Commons, sin clave). Pruebas:
  `Pruebas\ui\todas.sh` (resultado en `todas.log`); usan un navegador sin ventanas, nunca el Chrome de Manu.
  Auditoría 3 (`Pruebas\audit6\`, servidor y pantallas): arreglada; pruebas nuevas en `Pruebas\ui\audit3-test.mjs`.
  Revisión independiente de esos arreglos (`Pruebas/audit7/INFORME.md`): 9 hallazgos, arreglados (`Pruebas/carreras.mjs`, `cantidades.mjs`, `polaco.mjs`).
  PocketBase de pruebas: arrancar SIEMPRE con `serve()` de `Pruebas/pocketbase.mjs` (crea el superusuario; si no, cada arranque abre
  una pestaña «pbinstall» en el Chrome de Manu).
  La ficha del producto se guarda sola (`ItemDetail.tsx`: pausa de 0,7 s y al salir; el nombre, al salir o con Guardar);
  borrar una lista pregunta siempre con `RemoveListAsk.tsx`; dobles toques: `src/lib/doubleTap.ts`.
  Después: registro con Google o correo (diseño en MEJORAS.md, falta la respuesta de Manu) y tickets (faltan tickets reales).
- PUBLICADO 2026-12-26 (copia previa `Copias/pb_data-20261226-031729`, recuentos iguales, sin migraciones): mejoras 11, 12 y 13.
  Sin conexión: `src/lib/outbox.ts` (marcar, cantidades, notas y productos nuevos esperan en el móvil; el producto nuevo lleva ya su id
  definitivo, así que reenviarlo no lo duplica), `scripts/sw.template.js` + `vite.config.ts` (service worker), `useList.ts`. El servidor
  calcula cuándo se hizo con `touched_at`/`sent_at` (`pb_hooks/lib/purchases.js`). Atrás: `src/lib/router.ts`.
  Más fácil: `ItemDetail.tsx` (Editar / Más opciones), `textSize.ts` (usa `zoom`), `tips.ts`, `usual.ts`, `useDialog.ts`, Tienda con «Lo tengo / No hay».
  Pruebas del servidor en GitHub antes de publicar (`.github/workflows/deploy.yml`) y tarea «BabelCart - revisión nocturna»
  (`scripts/check-nightly.mjs`, 5:00, registro en `Copias/revision.log`). Pruebas: `Pruebas/ui/todas.sh` (16 grupos) y servidor 109/109.
- PUBLICADO 2026-12-26 (solo app): nº 14, errores que se callaban (crear, archivar y borrar lista), confirmación en «Access for all lists»,
  categorías propias a salvo de «Clean orphans», código y 45 textos sin uso fuera. Prueba `Pruebas/ui/errores-test.mjs`.
  Siguiente: respuestas de Manu (ver MEJORAS.md: seguridad, registro, tickets reales).
- Decisiones: los enlaces de fotos no se guardan (el servidor trae la imagen y se sube como propia); el bloqueo de fotos
  vive en `photo_blocks`, no en users; al cambiar de cuenta la app se recarga (el tiempo real rechaza cambiar de persona).
- Fotos: revisión con IA de cada foto antes de servirla
  (`pb_hooks/lib/photo_review.js`, `babelcart_photo_review.pb.js`, migración aditiva 1792540014), compresión a 1280 px y
  100 KB máx. (`src/lib/photoUpload.ts`), miniaturas `?thumb=100x100`, Admin → Photo review. Una foto rechazada nunca se
  guarda. Prueba: `Pruebas\fotos-peso\review-test.mjs` (IA simulada). Orden al publicar:
  deploy-server.ps1, después push y deploy-app.ps1. Pendiente aparte: cuentas verificadas, detective nocturno, textos
  legales, fotos solo para miembros de la lista.
- Pendiente: mirar en el registro del servidor la primera traducción real (`/api/babelcart/translate`, sin 502).
- Tickets y precios: diseño acordado en `Pruebas\tickets\DISENO.md` (no versionado). Nada programado.
- Copia de cada semana (domingos 3:30, decidido por Manu 2026-12-25; antes diaria): `scripts/backup-nightly.mjs` → `J:\Backups\BabelCart` (tarea programada «BabelCart - copia nocturna»).
- El proyecto está en D:\MyProjects\ShoppingList desde el 2026-12-02 (las rutas C: de abajo son antiguas).

## Hecho (published unless noted)
- Mobile redesign phases 1–7; Fluent 3D icons; admin fixes; themes per screen.
- Admin: mobile home with groups; desktop (≥1024 px) sidebar + Users/Lists tables; admin texts in English.
- User public ID `users.tag` (K7M-2QX), in-app notifications + admin messages, add sheet (instant add,
  results grow upwards, quantity field with common quantities), suggestion ranking (`src/lib/suggestRank.ts`,
  checked over the whole dictionary with `npm run check:suggest`).
- Real screens in the URL + Back closes sheets (`src/lib/router.ts`); product detail is a full page.
- Lists no longer "disappear": session keep-alive, loading/error states (`src/hooks/useAuth.ts`, `useList.ts`).
- Server also serves the app at `/ShoppingList/` (pb_public) + one-time session transfer
  (migration 1792540007, `pb_hooks/babelcart_transfer.pb.js`) — **backend deployed, frontend commit 87ef90a NOT pushed**.
- Petición 030: server moved to `Servidor\`, backups to `Copias\`, tools to `Pruebas\` (all git-ignored);
  NSSM service updated; commit e48e8f9 **not pushed**.
- 2026-11-09: service wouldn't start (pointed to WinGet `Links\nssm.exe`, folder gone). Copied win64 nssm.exe to
  `Servidor\nssm.exe`, `sc.exe config PocketBase binPath=` to it (rest of the config untouched), RUNNING, Automatic,
  /api/health 200 local + Funnel. `deploy-server.ps1` now falls back to `<PbDir>\nssm.exe` when nssm isn't in PATH
  (committed with HANDOFF.md, **not pushed**: it goes up together with 87ef90a + e48e8f9 once Manu has set the
  Tailscale route). Other NSSM services (Bazarr, bw-api, bw-ingress) point to existing nssm.exe files: not broken.

- 2026-11-13 published (Pages + server copy): "Mostrar en la tienda" (also from search), delete product/list
  stays/goes home correctly, Store shows qty/brand/note + phrases in the country's language, instant open from a
  device cache (`src/lib/deviceCache.ts`). Router: `closeThenGo()` (flushSync) for "close overlay + navigate".

- 2026-11-13 (server + app published): superuser blocked through the proxy (babelcart_security.pb.js); Anthropic
  retries; batch catalog generation; catalog import/export (admin ⋯ menu); photo picker (file/URL/paste);
  singular/plural search; regional words (`<lang>-<CC>` keys, admin "Regional" button, dictionary.regional_checked);
  purchase log `purchases` (migration 1792540008) + `lists.clear_bought` (hourly sweep, default daily) → history in
  Bought, "Most bought", stats by product, category order by buying; admin mode (1792540009: admins work in any list
  without being members). Backups of the day: Copias\pb_data-20261113-1103, -1332, -1413.

- 2026-11-13 later: wake from standby fixed (catalog kept on device, refreshed ≤ every 6 h; index for regional
  words; gzip middleware babelcart_gzip.pb.js) — wake 573 KB → 6 KB. Fixed: /translate dictionary poisoning,
  Anthropic retry budget (25 s), price book kept when bought items are cleared, category order uses days before
  today, deploy-server.ps1 nssm stderr. Backup Copias\pb_data-20261113-1502.

- 2026-11-13 evening: product memory (migration 1792540011, babelcart_product_memory.pb.js): comments / history /
  prices belong to list + product_key and survive the clearing of bought items; a product added again gets its
  last photo and brand back (purchases.photo/brand). Backup Copias\pb_data-20261113-1603.

- 2026-11-13 18:30 audit (app only, published): Regional failed 18× in the live log with "invalid JSON" at ~30 s =
  reply cut at 8000 output tokens (Spanish, 10 countries × 40 products); retrying the same batch failed again.
  RegionalDialog: batch = 200 / countries (8..40) + a cut reply is retried as two halves (headless test with faked
  cut replies: 878/878, 0 failed). Also retries ×3 + "Retry the N failed" (d344e33). eslint ignores Pruebas/Servidor/
  Copias (`eslint .` hung on the Chrome profiles). Verified: tsc, eslint, npm audit 0, test:pb 93/93 on pbcopy4
  (hooks from Pruebas\hooks-test, synced), memory-test 13/13, live log 8 h: no slow non-AI requests.
  Read-only log tools: Pruebas\babelcart-tools\audit-logs.mjs, regional-log.mjs.

- 2026-11-13 18:50 audit fixes (commit "fix: audit 18:30"): photos shrunk to 1280 px WebP before upload; removed
  photo stays removed; memory + purchases follow a rename / late translation (SQL rekey in
  babelcart_product_memory.pb.js); migration 1792540012 (login alerts off: no SMTP; item_photos.uploaded_by no
  cascade); Regional spend counts cut replies. Tested on Pruebas\pbcopy5 (copy of today's data, :8095):
  fixes2-test 14/14, test:pb 93/93. App published (Pages + server copy).
  ACTIVE since Manu's admin restart ~19:30 (backup Copias\pb_data-20261113-reinicio, integrity ok): migration 0012
  applied, alerts off, superuser 403 from outside, counts vs Copias 1846 identical except dictionary +203 (Manu's
  generation). NOTE: counts.mjs needs the data.db path as argument (counts2.mjs = the other tables).
  (Before:) new hooks/migration were copied into Servidor\ but the service was never restarted —
  `nssm stop/start` needs Administrator (fails with exit 3 "Access is denied"; deploy-server.ps1 #Requires admin).
  Manu: restart from an Administrator PowerShell (stop, backup, start); then check with
  `node Pruebas\babelcart-tools\check-0012.mjs` (last migration must be 1792540012, alerts 0).
  LESSON: without admin, Get-Process shows Path empty, so a `Path -like "*Servidor*"` "is it stopped?" check passes
  falsely. Use `nssm status PocketBase` (must say SERVICE_STOPPED) and check nssm's exit code. Backups 18:42 and 18:46
  were copied with the service running; check-backups.mjs (PRAGMA integrity_check) says all Copias are ok.
- 19:10 Generate items: "cut by the token limit before any complete entry" (4 batches, ~73 s = full 16000 tokens;
  60×7 langs needs ~4000 → the model wrote notes before the JSON). seed-dictionary now sends a JSON schema
  (output_config.format, fallback without it on a 400); cut replies log their head via $app.logger(). Dry-run tested
  only — the real call is verified after the admin restart (look in the log for "structured output refused").
  Hooks copied into Servidor\pb_hooks, waiting for that restart too.
- Ollama on the server (11434), tested 2026-11-13 (Pruebas\babelcart-tools\ollama-compare.mjs vs catalog):
  glm-5.3-flash:cloud and gpt-oss:120b-cloud answer "Add usage credits or subscribe" (not free); llama3.2:3b local
  (CPU) gets 3/90 identical, mangles names ("hat" → es «gato»). Decision: keep Claude for translations.
- Orphan photo cleanup (Manu OK'd): babelcart_photos.pb.js + lib/photos.js, Sundays 04:30, deletes item_photos used
  by no item/purchase and older than 30 days (photos-test.mjs 4/4 on pbcopy5). Today 2 orphans (5 MB). Copied into
  Servidor\pb_hooks, active after the admin restart.

- 20:05 "Salir de la lista" left on the server but the app stayed in the list (one goBack landed on another entry of the
  same list; admins can still read it). router goBackOut() backs past every entry of the list (leave-setup.mjs +
  leave-extra.mjs: old build stays, new goes home; mobile + desktop). Published.
- Admin options (Manu OK 2026-11-13, commit 69f444f, ACTIVE + published): Ajustes → Admin (admin panel button, search/open
  any list, "Edit lists I'm not a member of" = users.admin_edit). Migration 1792540013 (admin_edit + item-level write
  rules need it for non-member admins; default read-only), babelcart_admin.pb.js (non-member admin shows as "Admin",
  also in notifications). Tested on pbcopy5: admin-ro-test 21/21, test:pb 93/93, admin-ui-setup headless ok.
  Live rules == tested rules (rules-compare.mjs). Files copied into Servidor\. Manu restarted as admin (backup Copias\pb_data-20261113-admin,
  integrity ok): last migration 1792540013, live rules == tested copy, counts identical to the backup, Pages + server copy
  have the new app. Manu's admin_edit starts OFF (read-only in lists he is not a member of).

## Auditoría 2026-11-13 — still open (decide with Manu)
- AI cost: no per-user daily quota on translate / translate-ui / parse-receipt; no size cap on translate-ui
  strings and receipt images. Set a monthly limit in console.anthropic.com meanwhile.
- list_members updateRule: an approver (any_member mode) can reject the owner (rule change → ask).
- Invite codes 6 chars + /join without rate limit; purchases visible to members from before they joined.
- Frontend: failed writes look successful (`catch { /* realtime will sync */ }`); list cache not cleared on
  404/403; late background sign-in can undo a profile edit; AddItemSheet loses qty/note on quick close; unit
  select saves unsaved edits; Spanish hardcoded in ItemDetail and in stored history texts.
- Ops: no automatic / off-machine backups; NSSM stdout/stderr not logged.

## Auditoría 2026-11-12 (pendiente, por prioridad)
1. DONE 2026-11-13 (superuser block, verified 403 from outside). Manu: still enable MFA at http://127.0.0.1:8090/_/.
   Italian is NOT in the server's enabled_langs (en es pl de fr pt nl): enabling it in the admin did not save.
2. Anthropic cost abuse: free unlimited accounts + translate/translate-ui/parse-receipt without quota/size caps.
3. No automatic/off-machine backups (newest Copias 2026-11-02); C: only ~9.5 GB free.
4. deploy-server.ps1: empties hooks/migrations before copy, no auto-backup/rollback, -Force skips -Reset prompt.
5. Failed writes look successful (`catch { /* realtime will sync */ }` in ListDetailPage); cache not cleared on
   404/403 of a list; list_members update rule lets an approver reject the owner; 6-char invite codes, /join
   without rate limit; brand dictionary key taken from model output.
6. Perf: dictionary re-downloaded on every return (liveConfig.ts:55); overview fetches all items; raw photos.
7. Minor: no service stdout/stderr logs; Pages workflow without lint; hardcoded Spanish in ItemDetail and item
   history; tap targets < 44 px; changelog in main chunk.

## Pendiente
1. Done 2026-11-10: Manu added the Tailscale route `/ShoppingList` → `http://127.0.0.1:8090/ShoppingList`.
   Lesson: `tailscale serve ...` REMOVES Funnel on that port; always give Manu `tailscale funnel --bg ...` instead
   (he restored it that way; all 443 paths public again). Commits 87ef90a, e48e8f9, 1609c07 pushed. Still to
   check from outside the tailnet (phone on mobile data, Tailscale off) and to test "Abrir en el servidor" with Tailscale on.
2. **iPhone (Marta) shows the app without CSS** — waiting for her tests (wait for load, reload, private tab,
   iOS version, content blockers). If it's a stale cache: add a self-reload when the stylesheet is missing.
3. Proposed, waiting for Manu: Ajustes de la lista + Importar tique as pages; "Para otro momento"; habituales
   (needs a durable purchase log); brainstorm of list types (historial, top 100, plantillas, kit de viaje…).
4. Later: inactivity auto-delete with 30-day trash (default OFF); desktop Contenido + Sistema (inline-edit
   catalog, phrases, languages, stats, versions, editable roadmap in app_config "roadmap").
5. Small: hung vite pid 22052 (:5173, since 20-10) — Manu closes it; `C:\pocketbase\tailscale-serve-backup.json`
   destination — Manu decides; empty `C:\BabelCart-backups` left in place.

## Decisiones (y por qué)
- Real data: never `-Reset`, migrations additive only, backup before every backend deploy (service stopped and
  checked: no process, or the copy gets -wal files), test migrations on a copy on :8092, backend before frontend.
- Fix and verify generally, never only against the user's examples (whole-dictionary checks, broken-variant tests).
- Admin texts in English; app texts in es/en/pl by hand, other languages via admin-generated UI translations.
- Session transfer by one-time code (5 min, single use) rather than credentials in the URL.

## Ficheros clave
- Server runtime: `Servidor\` (NSSM `PocketBase` run by `Servidor\nssm.exe`, :8090, `--dir=Servidor\pb_data`);
  backups `Copias\`.
- Deploy: `pocketbase\deploy-server.ps1` (no -Reset), `pocketbase\deploy-app.ps1` (server copy of the app).
- Backend tests: `npm run test:pb -- --url http://127.0.0.1:8092 --dry-run --admin-email <copy superuser>`.
- Test tooling (not versioned): `Pruebas\babelcart-tools\` (shot.mjs = headless Chrome screenshots, counts.mjs =
  read-only record counts), `Pruebas\mover-servidor.ps1` (-Prueba / -Deshacer).
- Coordination with other sessions: `C:\MyProjects\coordinacion\peticiones\030-orden-de-carpetas.md`.
