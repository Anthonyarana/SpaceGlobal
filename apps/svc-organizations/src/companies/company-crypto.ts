// R2 T171: razón social, RUC y dirección se guardan cifrados; la unicidad del RUC por país usa una huella HMAC de
// `pais:ruc` (FR-013, FR-033; research.md §5).
import { Inject, Injectable } from '@nestjs/common';
import { normalizeTaxId } from '@spaceglobal/contracts';
import { hmacSha256, PersonalDataCipher, toBytes } from '@spaceglobal/service-kit';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

type Context = 'empresa.razon_social' | 'empresa.identificacion' | 'empresa.direccion' | 'establecimiento.direccion' | 'documento.observacion' | 'decision.motivo';

@Injectable()
export class CompanyCrypto {
  private readonly cipher: PersonalDataCipher<Context>;
  private readonly indexKey: Buffer;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.cipher = new PersonalDataCipher<Context>(config.piiKeys);
    this.indexKey = config.rucIndexKey;
  }

  encrypt(value: string, context: Context) {
    return toBytes(this.cipher.encrypt(value, context));
  }

  decrypt(value: Uint8Array, context: Context): string {
    return this.cipher.decrypt(value, context);
  }

  taxIdIndex(country: string, taxId: string) {
    return toBytes(hmacSha256(this.indexKey, `${country}:${normalizeTaxId(taxId)}`));
  }
}
