// R2B T331: subir y enviar los documentos de un negocio (spec 003, historia 3), como quien administra y como
// miembro, con axe y a 320 píxeles. Todos los documentos son inventados.
import { crc32, deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import {
  BUSINESS,
  createAccount,
  createInvitation,
  expectNoSideScroll,
  newPerson,
  registerBusinessAndOpenTeam,
} from '../support/team.js';

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
  chunk('IDAT', deflateSync(Buffer.from([0, 0x55]))),
  chunk('IEND', Buffer.alloc(0)),
]);
const pdf = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 1\ntrailer\n<<>>\nstartxref\n40\n%%EOF\n',
  'latin1',
);

const upload = (page: Page, document: string, buffer: Buffer, name: string, mimeType: string) =>
  page.getByLabel(`Archivo para ${document}`).setInputFiles({ name, mimeType, buffer });

const card = (page: Page, document: string) => page.getByRole('listitem', { name: document });

test.describe('Verificación de un negocio', () => {
  test('quien administra sube y envía; un miembro solo ve el estado', async ({ page, browser, expectAccessible }) => {
    await page.goto('/registro');
    await createAccount(page, 'Ana Pérez');
    await expect(page).toHaveURL(/\/bienvenida$/);
    await registerBusinessAndOpenTeam(page);
    const invitation = await createInvitation(page);
    await page.getByRole('link', { name: 'Volver al negocio' }).click();
    await page.getByRole('link', { name: 'Verificación', exact: true }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Verificación del negocio' })).toBeVisible();
    for (const name of [
      'Certificado del RUC',
      'Nombramiento del representante legal',
      'Documento de identidad del representante',
    ]) {
      await expect(card(page, name)).toContainText('Falta cargar');
    }
    const send = page.getByRole('button', { name: 'Enviar a revisión' });
    await expect(send).toBeDisabled();
    await expectAccessible();
    await expectNoSideScroll(page);

    // El nombre y el tipo dicen PDF, pero el contenido no lo es.
    await upload(page, 'Certificado del RUC', Buffer.from('solo texto'), 'ruc.pdf', 'application/pdf');
    await expect(page.getByRole('alert')).toContainText('no es un PDF, JPG o PNG');

    await upload(page, 'Certificado del RUC', png, 'ruc.png', 'image/png');
    await expect(card(page, 'Certificado del RUC')).toContainText('Cargado, sin enviar');
    await card(page, 'Certificado del RUC')
      .getByRole('button', { name: /^Ver/ })
      .click();
    const image = card(page, 'Certificado del RUC').getByRole('img');
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(1);

    await upload(page, 'Nombramiento del representante legal', pdf, 'nombramiento.pdf', 'application/pdf');
    const download = page.waitForEvent('download');
    await card(page, 'Nombramiento del representante legal')
      .getByRole('link', { name: /^Descargar/ })
      .click();
    expect((await download).suggestedFilename()).toBe('documento-appointment.pdf');
    await upload(page, 'Documento de identidad del representante', pdf, 'id.pdf', 'application/pdf');
    await expect(card(page, 'Documento de identidad del representante')).toContainText('Cargado, sin enviar');

    await page.setViewportSize({ width: 320, height: 800 });
    await expectNoSideScroll(page);
    await expectAccessible();

    await send.click();
    await expect(page.getByRole('region', { name: 'Verificación', exact: true })).toContainText('En revisión');
    await expect(card(page, 'Certificado del RUC')).toContainText('Enviado');
    await expect(page.getByRole('button', { name: /^Reemplazar/ })).toHaveCount(0);
    await expect(send).toHaveCount(0);
    await expect(page.getByText('Enviaste tus documentos. Ahora están en revisión.')).toBeVisible();
    await expectAccessible();
    const verificationPath = new URL(page.url()).pathname;

    const member = await newPerson(browser, 'Luis Mora');
    await member.page.goto(invitation.path);
    await member.page.getByRole('button', { name: /Aceptar/ }).click();
    await expect(member.page.getByRole('heading', { level: 1, name: BUSINESS })).toBeVisible();
    await member.page.goto(verificationPath);
    await expect(member.page.getByText('Los documentos solo los ve quien administra el negocio.')).toBeVisible();
    await expect(member.page.getByText('En revisión', { exact: true })).toBeVisible();
    await expect(member.page.getByRole('heading', { name: 'Documentos' })).toHaveCount(0);
    await member.page.setViewportSize({ width: 320, height: 800 });
    await expectNoSideScroll(member.page);
    await member.context.close();
  });
});
