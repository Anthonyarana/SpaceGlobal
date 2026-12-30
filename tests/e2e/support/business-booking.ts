// R4 fase 7 (T552, FR-020, FR-031): una administradora autoriza a un miembro, que reserva a nombre del negocio; al
// quitarle el permiso, ya no puede pagar ni reservar por él. Va dentro del recorrido de R3 porque necesita una oferta
// publicada. Negocio y personas inventados; el negocio queda pendiente y sin nada publicado.
import type { Browser, Page } from '@playwright/test';
import { expect, expectAccessibleOn } from './axe.js';
import { BUSINESS, createInvitation, expectNoSideScroll, newPerson, registerBusinessAndOpenTeam } from './team.js';

const check = async (page: Page) => {
  await expectNoSideScroll(page);
  await expectAccessibleOn(page);
};

/** `offer` es la ruta de una oferta publicada con libre de 16:00 a 17:00 ese día. */
export async function bookForBusiness(browser: Browser, viewer: Page, offer: string, day: string, tag: string) {
  const publicName = `Eventos del Puerto ${tag}`;
  const size = viewer.viewportSize();
  const boss = await newPerson(browser, 'Carla Inventada');
  const member = await newPerson(browser, 'Dani Inventado');
  if (size) {
    await boss.page.setViewportSize(size);
    await member.page.setViewportSize(size);
  }

  await registerBusinessAndOpenTeam(boss.page);
  const companyId = /negocios\/([0-9a-f-]{36})/.exec(boss.page.url())?.[1] ?? '';
  const invitation = await createInvitation(boss.page);
  await member.page.goto(invitation.path);
  await member.page.getByRole('button', { name: 'Aceptar invitación' }).click();
  await expect(member.page.getByRole('heading', { level: 1, name: BUSINESS })).toBeVisible();

  // R4 fase 8 (FR-031): un miembro no ve las reservas recibidas del negocio.
  await expect(member.page.getByRole('link', { name: 'Ver reservas recibidas' })).toHaveCount(0);
  await member.page.goto(`/negocios/${companyId}/reservas`);
  await expect(member.page.getByText('Solo quien administra el negocio ve sus reservas recibidas.')).toBeVisible();
  await check(member.page);

  // Sin autorización no se pregunta quién reserva.
  await member.page.goto(offer);
  await expect(member.page.getByRole('button', { name: 'Reservar' })).toBeEnabled();
  const who = member.page.getByRole('group', { name: '¿Quién reserva?' });
  await expect(who).toHaveCount(0);

  await boss.page.reload();
  const row = boss.page.getByRole('listitem').filter({ hasText: 'Dani Inventado' });
  const permission = row.getByRole('checkbox', { name: 'Puede reservar a nombre del negocio' });
  // «click» y no «check»: la casilla cambia al empezar a guardar, no en el mismo instante del toque.
  await permission.click();
  await expect(boss.page.getByText('Dani Inventado ya puede reservar a nombre del negocio.')).toBeVisible();
  await expect(permission).toBeChecked();
  await check(boss.page);

  await member.page.reload();
  await who.getByRole('radio', { name: BUSINESS }).check();
  await member.page.getByLabel('Otra fecha').fill(day);
  await member.page.getByRole('button', { name: '16:00 Libre' }).first().click();
  await member.page.getByRole('button', { name: '16:30 Libre' }).first().click();
  const book = member.page.getByRole('button', { name: 'Reservar' });
  await book.click();
  // Sin nombre público no se puede; el miembro no lo pone.
  await expect(member.page.getByText('el negocio necesita un nombre público', { exact: false })).toBeVisible();
  await expect(member.page.getByText('Pide a quien administra', { exact: false })).toBeVisible();
  await check(member.page);

  // Pendiente de verificación, la administradora ya puede ponerlo.
  await boss.page.goto(`/negocios/${companyId}`);
  const name = boss.page.getByRole('region', { name: 'Nombre público' });
  await name.getByRole('button', { name: 'Elegir nombre público' }).click();
  await name.getByRole('textbox', { name: /Nombre público/ }).fill(publicName);
  await name.getByRole('button', { name: 'Guardar nombre' }).click();
  await expect(name.getByRole('status')).toHaveText('Se guardó el nombre público.');

  await book.click();
  await expect(member.page.getByRole('heading', { name: 'Tu horario está guardado' })).toBeVisible();
  await expect(member.page.getByRole('definition').filter({ hasText: publicName })).toBeVisible();
  await check(member.page);
  await member.page.getByRole('link', { name: 'Revisar y pagar' }).click();
  await expect(member.page.getByText('y el nombre público de tu negocio', { exact: false })).toBeVisible();
  await check(member.page);
  const booked = new URL(member.page.url()).pathname;

  // La administradora la ve en «Mis reservas», con quién reservó, y no puede pagarla.
  await boss.page.goto('/cuenta/reservas');
  await boss.page.getByRole('combobox', { name: 'De quién' }).selectOption({ label: BUSINESS });
  await expect(boss.page.getByText(`A nombre de ${publicName}`)).toBeVisible();
  await expect(boss.page.getByText('Reservó Dani Inventado')).toBeVisible();
  await check(boss.page);
  await boss.page.goto(booked);
  await expect(boss.page.getByText('La guardó Dani Inventado. Solo esa persona puede pagarla.')).toBeVisible();
  await expect(boss.page.getByRole('heading', { name: 'Confirmar y pagar' })).toHaveCount(0);
  await check(boss.page);

  // Le quita el permiso: ya no puede pagar a su nombre ni elegirlo para reservar.
  await boss.page.goto(`/negocios/${companyId}/equipo`);
  await permission.click();
  await expect(boss.page.getByText('Dani Inventado ya no puede reservar a nombre del negocio.')).toBeVisible();
  await expect(permission).not.toBeChecked();
  await member.page.getByRole('checkbox', { name: 'Leí las reglas del lugar y las acepto' }).check();
  await member.page.getByRole('button', { name: /^Pagar / }).click();
  await expect(member.page.getByText('Ya no puedes pagar a nombre de ese negocio', { exact: false })).toBeVisible();
  await check(member.page);
  await member.page.goto(offer);
  await expect(member.page.getByRole('button', { name: 'Reservar' })).toBeEnabled();
  await expect(who).toHaveCount(0);

  await boss.context.close();
  await member.context.close();
}
