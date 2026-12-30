// R3 T448 (FR-040, FR-041, SC-005): el recorrido completo contra los servicios reales, sin datos simulados: registrar un
// negocio, ponerle nombre y logo, registrar un espacio con fotos y horario, publicarlo, verlo sin cuenta y suspender el
// negocio para que desaparezca. Cada pantalla con axe y sin desplazamiento de lado, en un celular de 320 px y en un
// computador. Que los textos salgan de los archivos de idioma lo comprueba apps/web/src/i18n-keys.spec.ts.
// R4 fase 2: con las reglas para reservar, el descuento, las horas y el total (sala de $10, 30 % de 14 a 16: de 13 a 15
// son $17).
// R4 fase 3: se busca ese horario por fecha, la tarjeta trae el total y la ficha se abre con él ya elegido.
// R4 fase 4A: dos personas lo quieren a la vez: a una se le guarda 15 minutos y la otra lo sabe. Quien entra para
// reservar conserva lo elegido, y lo guardado ya no sale al buscar.
// R4 fase 4B: lo guardado se ve en «Mis reservas» y en la ficha al recargar; el negocio no puede bloquear esa hora ni
// quitarla del horario, y ve cuál estorba.
// R4 fase 6A: quien guardó lee las reglas, un pago rechazado la deja guardada, y con doble toque en «Pagar» queda una
// sola reserva confirmada con un solo cobro. Confirmada, sigue estorbando igual.
// R4 fase 6B: la dirección exacta aparece solo al confirmar, y el historial dice quién.
// R4 fase 7: un miembro autorizado reserva a nombre de su negocio, y sin el permiso ya no puede.
// R4 fase 10 (T564): al suspender al negocio que ofrece, lo confirmado se anula y se devuelve todo, una sola vez.
// Lo que deje, también si se corta, lo quita de la vista scripts/clean-journey.mjs.
import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expectAccessibleOn as axeOn, expect, test } from '../support/axe.js';
import { bookForBusiness } from '../support/business-booking.js';
import { phonePhoto } from '../support/photo.js';
import { choose, createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';
import { cleanJourney } from '../support/clean-journeys.js';
import { announceSuspension, approvedCharges, isLocal, refundsOf, setVerification } from '../support/verification.js';

/** Un día con anticipación de sobra. */
const bookingDay = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(Date.now() + 3 * 86_400_000);

const PASSWORD = 'caballo correcto batería grapa';

/** Una cuenta de cliente inventada, por la API y sin abrir sesión en ningún navegador. */
async function newCustomer(request: APIRequestContext, origin: string, email: string) {
  const docs = (await (await request.get('/api/identity/legal-documents')).json()) as Array<{ id: string; type: string }>;
  const id = (type: string) => docs.find((d) => d.type === type)?.id;
  const res = await request.post('/api/identity/accounts', {
    headers: { Origin: origin },
    data: {
      fullName: 'Luis Mora',
      email,
      password: PASSWORD,
      location: { country: 'EC' },
      isAdult: true,
      termsDocumentId: id('TERMS'),
      privacyDocumentId: id('PRIVACY'),
    },
  });
  expect(res.status(), 'cuenta de prueba creada').toBe(201);
}

async function signIn(page: Page, email: string) {
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function expectTotal(page: Page) {
  await expect(page.getByText('De 13:00 a 15:00')).toBeVisible();
  await expect(page.getByText('1 hora con 30 % de descuento')).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: '17,00' })).toBeVisible();
}

/** Marca de 13:00 a 15:00 y comprueba el total. */
async function pickHours(page: Page) {
  await page.getByLabel('Otra fecha').fill(bookingDay());
  // La primera de cada nombre es la del día elegido: debajo siguen las del día siguiente.
  await page.getByRole('button', { name: '13:00 Libre' }).first().click();
  await page.getByRole('button', { name: '14:30 Descuento' }).first().click();
  await expectTotal(page);
}

async function journey(page: Page, expectAccessible: () => Promise<void>, request: APIRequestContext) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  const tag = randomUUID().slice(0, 8);
  const title = `Sala del recorrido ${tag}`;
  const publicName = `Salas de Prueba ${tag}`;

  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez', `recorrido.${tag}@ejemplo.com`);
  await registerBusinessAndOpenTeam(page);
  const companyId = /negocios\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';

  try {
    // El establecimiento, donde estará el espacio.
    await page.getByRole('link', { name: 'Volver al negocio' }).click();
    await page.getByRole('link', { name: 'Establecimientos' }).click();
    await page.getByRole('button', { name: 'Registrar establecimiento' }).click();
    await page.getByLabel('Nombre del establecimiento').fill(`Sede reservada ${tag}`);
    await choose(page, /^Provincia/, 'Pichincha');
    await choose(page, /^Ciudad/, 'Distrito Metropolitano de Quito', 'quito');
    await page.getByLabel('Dirección').fill('Calle Que No Debe Verse 9');
    await check();
    await page.getByRole('button', { name: 'Guardar establecimiento' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Se guardó' })).toBeVisible();

    setVerification(companyId, 'VERIFICADA');

    // Nombre público y logo.
    await page.goto(`/negocios/${companyId}`);
    const name = page.getByRole('region', { name: 'Nombre público' });
    await name.getByRole('button', { name: 'Elegir nombre público' }).click();
    await name.getByRole('textbox', { name: /Nombre público/ }).fill(publicName);
    await name.getByRole('button', { name: 'Guardar nombre' }).click();
    await expect(name.getByRole('status')).toHaveText('Se guardó el nombre público.');
    const logo = page.getByRole('region', { name: 'Logo' });
    const picture = await phonePhoto(page, 1200, 600);
    await logo.getByLabel('Elegir logo').setInputFiles({ name: 'logo.jpg', mimeType: 'image/jpeg', buffer: picture });
    // Otras pruebas también suben: si justo hay muchas, se hace lo que dice el aviso, esperar y volver a guardar.
    await expect(async () => {
      await logo.getByRole('button', { name: 'Guardar logo' }).click({ timeout: 2_000 });
      await expect(logo.getByText('Se guardó el logo.')).toBeVisible();
    }).toPass({ intervals: [3_000], timeout: 40_000 });
    const rules = page.getByRole('region', { name: 'Reglas para reservar' });
    await rules.getByLabel(/^Anticipación mínima/).fill('4');
    await rules.getByLabel('Tiempo libre entre reservas').selectOption('30');
    await rules.getByRole('button', { name: 'Guardar reglas' }).click();
    await expect(rules.getByText('Se guardaron las reglas.')).toBeVisible();
    await check();

    // El espacio, con sus fotos.
    await page.getByRole('link', { name: 'Mis recursos' }).click();
    await page.getByRole('link', { name: 'Registrar un espacio' }).click();
    await page.getByLabel('Tipo de espacio').selectOption({ label: 'Sala' });
    await page.getByLabel('Establecimiento').selectOption({ label: `Sede reservada ${tag}` });
    await page.getByLabel(/^Nombre/).fill(`Sala interna ${tag}`);
    await page.getByLabel(/^Descripción/).fill('Con luz natural y una mesa para ocho personas.');
    await page.getByLabel(/^Aforo/).fill('8');
    await page
      .getByLabel('Elegir fotos')
      .setInputFiles({ name: 'sala.jpg', mimeType: 'image/jpeg', buffer: picture });
    await page.getByLabel('Descripción de la foto nueva 1').fill('La sala vista desde la puerta');
    await check();
    await page.getByRole('button', { name: 'Registrar espacio' }).click();
    const stored = page.getByRole('status').filter({ hasText: /Se guardó el espacio en borrador\.|Se subieron las fotos\./ });
    // Si había muchas subidas, el espacio queda registrado con su foto elegida y se ofrece «Subir fotos».
    await expect(async () => {
      const again = page.getByRole('button', { name: 'Subir fotos' });
      if (await again.isEnabled({ timeout: 500 }).catch(() => false)) await again.click({ timeout: 2_000 });
      await expect(stored).toBeVisible();
    }).toPass({ intervals: [3_000], timeout: 40_000 });

    // Horario y oferta.
    const schedule = page.getByRole('region', { name: 'Horario semanal' });
    await schedule.getByRole('button', { name: 'Abierto siempre' }).click();
    await schedule.getByRole('button', { name: 'Guardar horario' }).click();
    await expect(schedule.getByText('Horario guardado.')).toBeVisible();
    await page.getByLabel(/^Título de la oferta/).fill(title);
    await page.getByLabel(/^Precio por hora/).fill('10');
    await page.getByRole('radio', { name: /Flexible/ }).check();
    await page.getByRole('checkbox', { name: 'Ofrecer descuento en unas horas' }).check();
    await page.getByLabel(/^Descuento \(%\)/).fill('30');
    for (const day of ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']) {
      await page.getByRole('checkbox', { name: day, exact: true }).check();
    }
    await page.getByRole('button', { name: 'Publicar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'La oferta está publicada.' })).toBeVisible();
    const resourceUrl = page.url();
    await check();

    // Sin cuenta, desde otro navegador.
    const context = await page.context().browser()!.newContext({
      viewport: page.viewportSize(),
      ignoreHTTPSErrors: true,
      baseURL: new URL(page.url()).origin,
      locale: 'es-EC',
    });
    const visitor = await context.newPage();
    // Las siluetas se ven mientras la lista no llega.
    let release = () => undefined as void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await visitor.route(/\/api\/catalog\/public\/offers(\?.*)?$/, async (route) => {
      await held;
      await route.continue();
    });
    await visitor.goto('/');
    const loading = visitor.getByRole('status').filter({ hasText: 'Cargando el catálogo' });
    await expect(loading).toBeVisible();
    await expect(loading.locator('.skeleton').first()).toBeVisible();
    release();
    const link = visitor.getByRole('link', { name: title });
    await expect(link).toBeVisible();
    await expect(loading).toHaveCount(0);
    await expectNoSideScroll(visitor);
    // R4: el buscador encuentra lo publicado por su ciudad y precio, y con un máximo más bajo no sale.
    const search = visitor.getByRole('search', { name: 'Buscador' });
    await choose(visitor, /^Ciudad/, 'Distrito Metropolitano de Quito', 'quito');
    await visitor.getByRole('button', { name: 'Salas', exact: true }).click();
    await search.getByLabel('Personas o unidades').fill('8');
    await search.getByRole('button', { name: 'Buscar' }).click();
    await expect(link).toBeVisible();
    await search.getByLabel('Hasta $ por hora').fill('1');
    await search.getByRole('button', { name: 'Buscar' }).click();
    await expect(link).toHaveCount(0);
    await search.getByRole('button', { name: 'Quitar filtros' }).click();
    await expect(link).toBeVisible();
    // R4: con fecha y horas, la tarjeta dice el total y la ficha se abre con ese horario.
    await choose(visitor, /^Ciudad/, 'Distrito Metropolitano de Quito', 'quito');
    await search.getByLabel('Fecha').fill(bookingDay());
    await search.getByLabel('Desde', { exact: true }).selectOption('13:00');
    await search.getByLabel('Hasta', { exact: true }).selectOption('15:00');
    await search.getByRole('button', { name: 'Buscar' }).click();
    await expect(visitor.getByRole('listitem').filter({ has: link })).toContainText('17,00 en total por 2 horas');
    await expectNoSideScroll(visitor);
    const dated = new URL(visitor.url()).search;
    await link.press('Enter');
    await expect(visitor.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(visitor.getByText(publicName)).toBeVisible();
    await expect(visitor.getByRole('img', { name: 'La sala vista desde la puerta' })).toBeVisible();
    // Del negocio solo sale lo público.
    for (const hidden of ['Calle Que No Debe Verse', 'Sede reservada', 'Eventos de Prueba', 'Sala interna']) {
      await expect(visitor.getByText(hidden)).toHaveCount(0);
    }
    await expectTotal(visitor);
    await expectNoSideScroll(visitor);
    const address = visitor.url();
    await visitor.getByRole('button', { name: 'Reservar' }).click();
    await expect(visitor).toHaveURL(/\/entrar\?/);

    // Las mismas páginas, con sesión y revisadas con axe.
    await page.getByRole('link', { name: 'Ver cómo se ve en el catálogo' }).click();
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await page.getByRole('button', { name: 'Reservar' }).click();
    await expect(page.getByText('Elige primero un horario.')).toBeVisible();
    await pickHours(page);
    // Quien ofrece no se reserva a sí mismo.
    await page.getByRole('button', { name: 'Reservar' }).click();
    await expect(page.getByText('No puedes reservar lo que ofrece tu propio negocio.')).toBeVisible();
    await check();
    await page.goto('/');
    await expect(page.getByRole('link', { name: title })).toBeVisible();
    await check();
    await page.goto(`/${dated}`);
    await expect(page.getByRole('link', { name: title })).toBeVisible();
    await check();

    // Dos personas quieren las mismas horas. La primera venía sin sesión: entra y sigue con lo que había elegido.
    const origin = new URL(page.url()).origin;
    const first = `reserva.${tag}@ejemplo.com`;
    const second = `tarde.${tag}@ejemplo.com`;
    await newCustomer(request, origin, first);
    await newCustomer(request, origin, second);
    await signIn(visitor, first);
    await expect(visitor).toHaveURL(address);
    await expectTotal(visitor);
    const other = await context.browser()!.newContext({
      viewport: page.viewportSize(),
      ignoreHTTPSErrors: true,
      baseURL: origin,
      locale: 'es-EC',
    });
    const late = await other.newPage();
    await late.goto(`/entrar?volver=${encodeURIComponent(address.slice(origin.length))}`);
    await signIn(late, second);
    await expectTotal(late);

    await visitor.getByRole('button', { name: 'Reservar' }).click();
    const kept = visitor.getByRole('heading', { name: 'Tu horario está guardado' });
    await expect(kept).toBeVisible();
    await expect(kept.locator('..')).toBeFocused();
    await expect(visitor.getByText(/^Te quedan 1[45]:\d\d minutos\.$/)).toBeVisible();
    await expect(visitor.getByRole('definition').filter({ hasText: '17,00' })).toBeVisible();
    await expectNoSideScroll(visitor);
    await axeOn(visitor);

    // Al volver a la oferta se le dice que ese horario es suyo, y puede elegirlo para cambiarlo.
    await visitor.getByRole('button', { name: 'Volver a la oferta' }).click();
    await expect(visitor.getByText(/^Tienes guardado el /)).toBeVisible();
    await expect(visitor.getByRole('button', { name: '14:30 Tu horario' }).first()).toBeEnabled();
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    // R4 4B: también después de recargar, con la fecha en la dirección.
    await visitor.reload();
    await expect(visitor.getByText(/^Tienes guardado el .*, de 13:00 a 15:00\./)).toBeVisible();

    // «Mis reservas» y el detalle.
    // R4 T564: también «Mis reservas» muestra siluetas mientras carga, con su texto.
    let show = () => undefined as void;
    const wait = new Promise<void>((resolve) => (show = resolve));
    const list = /\/api\/reservations\/bookings(\?.*)?$/;
    await visitor.route(list, async (route) => {
      await wait;
      await route.continue();
    });
    await visitor.goto('/cuenta/reservas');
    const reading = visitor.getByRole('status').filter({ hasText: 'Cargando tus reservas' });
    await expect(reading.locator('.skeleton').first()).toBeVisible();
    show();
    const mine = visitor.getByRole('link', { name: title });
    await expect(mine).toBeVisible();
    await expect(reading).toHaveCount(0);
    await visitor.unroute(list);
    await expect(visitor.getByText('De 13:00 a 15:00')).toBeVisible();
    await expect(visitor.getByText(/^Te quedan 1\d:\d\d minutos\.$/)).toBeVisible();
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    await mine.click();
    const notice = visitor.getByText('Guardamos este horario para ti.');
    await expect(notice).toBeVisible();
    await expect(notice.locator('..')).toBeFocused();
    await expect(visitor.getByRole('heading', { name: 'Historial' })).toBeVisible();
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    const booked = new URL(visitor.url()).pathname;
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    await visitor.goto(address);
    await visitor.getByRole('button', { name: 'Ver mi horario guardado' }).click();
    await expect(kept).toBeVisible();

    // La segunda lo veía libre: al tocar «Reservar» se entera, y se le ofrecen otras horas.
    await late.getByRole('button', { name: 'Reservar' }).click();
    const taken = late.getByText('Alguien tomó ese horario antes. No se te cobró nada.');
    await expect(taken).toBeVisible();
    await expect(taken.locator('..')).toBeFocused();
    await expect(late.getByRole('button', { name: '14:30 Ocupada' }).first()).toBeDisabled();
    await expectNoSideScroll(late);
    await axeOn(late);
    // La reserva de otra persona no existe para ella.
    await late.goto(booked);
    await expect(late.getByRole('heading', { name: 'No encontramos esa reserva' })).toBeVisible();
    await expectNoSideScroll(late);
    await axeOn(late);
    await other.close();

    // Paga (simulado). Sin marcar las reglas no se envía; rechazado, sigue guardada.
    await visitor.goto(booked);
    await expect(visitor.getByRole('heading', { name: 'Confirmar y pagar' })).toBeVisible();
    // R4 6B: sin confirmar, la dirección exacta no está.
    await expect(visitor.getByText('Calle Que No Debe Verse', { exact: false })).toHaveCount(0);
    await expect(visitor.getByText('El pago es simulado: no se cobra dinero', { exact: false })).toBeVisible();
    const rulesBox = visitor.getByRole('checkbox', { name: 'Leí las reglas del lugar y las acepto' });
    await expect(rulesBox).not.toBeChecked();
    const pay = visitor.getByRole('button', { name: /^Pagar .*17,00.*\(simulado\)$/ });
    await pay.click();
    await expect(visitor.getByRole('alert')).toContainText('marca que leíste las reglas');
    await expect(rulesBox).toBeFocused();
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    await rulesBox.check();
    await visitor.getByRole('button', { name: 'Simular un pago rechazado' }).click();
    const rejected = visitor.getByText('El pago simulado fue rechazado.', { exact: false });
    await expect(rejected).toBeVisible();
    await expect(rejected.locator('..')).toBeFocused();
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    await pay.dblclick();
    const confirmed = visitor.getByText('Tu reserva está confirmada.');
    await expect(confirmed).toBeVisible();
    await expect(confirmed.locator('..')).toBeFocused();
    await expect(visitor.getByRole('heading', { name: 'Confirmar y pagar' })).toHaveCount(0);
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    expect(approvedCharges(booked.split('/').pop()!), 'un solo cobro').toBe(1);
    // Confirmada: la dirección exacta y el historial con quién dio cada paso.
    await expect(visitor.getByRole('heading', { name: 'Dirección exacta' })).toBeVisible();
    await expect(visitor.getByText(/^Calle Que No Debe Verse 9, /)).toBeVisible();
    await expect(visitor.getByRole('listitem').filter({ hasText: 'Confirmada' })).toContainText('· Tú');
    // Después de recargar, en la lista y en la ficha sigue confirmada y ya no se ofrece pagar ni se cuenta el tiempo.
    await visitor.reload();
    await expect(visitor.getByRole('heading', { name: 'Historial' })).toBeVisible();
    await expect(visitor.getByText('Confirmada').first()).toBeVisible();
    await expect(visitor.getByRole('button', { name: /^Pagar / })).toHaveCount(0);
    await visitor.goto('/cuenta/reservas');
    await expect(visitor.getByRole('listitem').filter({ has: mine })).toContainText('Confirmada');
    await expect(visitor.getByText(/^Te quedan /)).toHaveCount(0);
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    await visitor.goto(address);
    await expect(visitor.getByRole('button', { name: '13:00 Ocupada' }).first()).toBeDisabled();
    await expect(visitor.getByText(/^Tienes guardado el /)).toHaveCount(0);

    // El negocio no puede bloquear esa hora ni quitarla del horario, y se le dice cuál estorba.
    await page.goto(resourceUrl);
    const blocks = page.getByRole('region', { name: 'Bloqueos' });
    await blocks.getByLabel('Empieza el').fill(bookingDay());
    await blocks.getByLabel('Hora de inicio').selectOption('14:00');
    await blocks.getByLabel('Termina el').fill(bookingDay());
    await blocks.getByLabel('Hora de fin').selectOption('14:30');
    await blocks.getByLabel('Tipo').selectOption({ label: 'Mantenimiento' });
    await blocks.getByRole('button', { name: 'Bloquear' }).click();
    const inTheWay = /de 13:00 a 15:00 · cantidad: 1$/;
    await expect(blocks.getByRole('alert')).toContainText('No se bloqueó nada');
    await expect(blocks.getByRole('listitem').filter({ hasText: inTheWay })).toBeVisible();
    await expect(blocks.getByRole('alert')).not.toContainText(first);
    await check();
    // Los tramos van de lunes a domingo: se quita el del día reservado.
    const weekday = new Date(`${bookingDay()}T12:00:00Z`).getUTCDay() || 7;
    await schedule.getByRole('button', { name: `Quitar el tramo ${weekday}`, exact: true }).click();
    await schedule.getByRole('button', { name: 'Guardar horario' }).click();
    await expect(schedule.getByRole('alert')).toContainText('No se guardó nada');
    await expect(schedule.getByRole('listitem').filter({ hasText: inTheWay })).toBeVisible();
    await check();
    // Lo guardado ya no sale al buscar ese horario.
    await visitor.goto(`/${dated}`);
    await expect(visitor.getByRole('status').filter({ hasText: 'Cargando el catálogo' })).toHaveCount(0);
    await expect(visitor.getByRole('search', { name: 'Buscador' })).toBeVisible();
    await expect(visitor.getByRole('link', { name: title })).toHaveCount(0);

    // R4 fase 8 (FR-031, FR-032): el negocio ve quién reservó, con su nombre y correo, y cuántas son nuevas.
    await page.goto(`/negocios/${companyId}`);
    const card = page.getByRole('region', { name: 'Reservas recibidas' });
    await expect(card.getByText('1 nueva', { exact: true })).toBeVisible();
    await check();
    await card.getByRole('link', { name: 'Ver reservas recibidas' }).click();
    const received = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title }) });
    await expect(received).toContainText('Luis Mora');
    await expect(received).toContainText(first);
    await expect(received.getByText('Nueva', { exact: true })).toBeVisible();
    await check();
    await received.getByRole('link', { name: title }).click();
    await expect(page.getByRole('link', { name: first })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Confirmada' })).toContainText('Quien reservó');
    await check();
    await page.getByRole('link', { name: 'Reservas recibidas' }).click();
    await expect(page.getByText('No hay reservas nuevas.')).toBeVisible();
    await expect(page.getByText('Nueva', { exact: true })).toHaveCount(0);
    await check();
    // Quien reservó no es del negocio: para esa persona, lo recibido no existe.
    const denied = await visitor.request.get(`/api/reservations/companies/${companyId}/received`);
    expect(denied.status()).toBe(404);

    // R4 fase 7: reservar a nombre de otro negocio.
    await bookForBusiness(context.browser()!, page, new URL(address).pathname, bookingDay(), tag);

    // Suspendido, desaparece en la consulta siguiente (SC-005).
    setVerification(companyId, 'SUSPENDIDA');
    announceSuspension(companyId);
    await visitor.goto(address);
    await expect(visitor.getByRole('heading', { name: 'Esta oferta no está disponible' })).toBeVisible();
    await visitor.getByRole('link', { name: 'Volver al catálogo' }).click();
    await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(visitor.getByRole('status').filter({ hasText: 'Cargando el catálogo' })).toHaveCount(0);
    await expect(visitor.getByRole('link', { name: title })).toHaveCount(0);

    // R4 T564 (FR-025): lo que estaba confirmado se anula y se devuelve todo. El aviso llega en unos segundos; si
    // Redis lo perdiera, el repaso lo trae en menos de medio minuto.
    const bookingId = booked.split('/').pop()!;
    await expect(async () => {
      await visitor.goto(booked);
      await expect(visitor.getByText('El negocio no está disponible', { exact: true })).toBeVisible({ timeout: 2_000 });
    }).toPass({ intervals: [3_000], timeout: 45_000 });
    await expect(visitor.getByText(/^Se anuló la reserva y se devuelve todo: .*17,00.* \(pago simulado\)\.$/)).toBeVisible();
    await expect.poll(() => refundsOf(bookingId), { message: 'una sola devolución' }).toBe(1);
    await expectNoSideScroll(visitor);
    await axeOn(visitor);
    await context.close();
  } finally {
    // Si algo falló a medias, lo inventado no queda a la vista ni ocupando horarios. Va directo a la base: funciona
    // también con la página ya cerrada porque se acabó el tiempo.
    cleanJourney(tag);
  }
}

test.describe('R3 completo, con los servicios reales', () => {
  test.skip(({ baseURL }) => !isLocal(baseURL ?? 'https://localhost'), 'Solo contra la base local');
  // Casi 600 pasos y una revisión de accesibilidad en cada pantalla: en una PC con Docker encendido pasa de 3 minutos.
  test.setTimeout(480_000);
  // De uno en uno en cada aparato: suben fotos de verdad y el gateway admite 3 subidas a la vez por origen. Los cuatro
  // juntos las piden en el mismo instante y a uno le toca «Hay muchas fotos en proceso».
  test.describe.configure({ mode: 'default' });

  test('publicar, verlo sin cuenta, guardar un horario y suspender', async ({ page, expectAccessible, request }) => {
    await journey(page, expectAccessible, request);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('cabe y es accesible', async ({ page, expectAccessible, request }) => {
      await journey(page, expectAccessible, request);
    });
  });
});
