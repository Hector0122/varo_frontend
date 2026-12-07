import * as m from '@mdi/js'
import { categoryStyle } from './categoryStyle'

// categoryStyle (copiado de la app nativa) da nombres de MaterialCommunityIcons;
// aquí van los SVG de @mdi/js de esos mismos nombres.
const PATHS: Record<string, string> = {
  'silverware-fork-knife': m.mdiSilverwareForkKnife,
  'cart-outline': m.mdiCartOutline,
  'car-outline': m.mdiCarOutline,
  'gas-station-outline': m.mdiGasStationOutline,
  'play-circle-outline': m.mdiPlayCircleOutline,
  'flash-outline': m.mdiFlashOutline,
  'medical-bag': m.mdiMedicalBag,
  'package-variant-closed': m.mdiPackageVariantClosed,
  'movie-open-outline': m.mdiMovieOpenOutline,
  'tshirt-crew-outline': m.mdiTshirtCrewOutline,
  'home-outline': m.mdiHomeOutline,
  'percent-outline': m.mdiPercentOutline,
  'cash-plus': m.mdiCashPlus,
  'bank-transfer-in': m.mdiBankTransferIn,
  'piggy-bank-outline': m.mdiPiggyBankOutline,
  'credit-card-outline': m.mdiCreditCardOutline,
  'school-outline': m.mdiSchoolOutline,
  paw: m.mdiPaw,
  'gift-outline': m.mdiGiftOutline,
  'tag-outline': m.mdiTagOutline,
}

export function categoryIcon(name: string): { path: string; color: string } {
  const { icon, color } = categoryStyle(name)
  return { path: PATHS[icon] ?? m.mdiTagOutline, color }
}
