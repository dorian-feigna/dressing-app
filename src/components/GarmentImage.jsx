import { useImageUrl } from '../data/DressingStore.jsx';
import { cx } from './ui.jsx';

/**
 * Image détourée d'un vêtement en « fausse 3D » :
 *  - ombre portée douce (la pièce semble posée au-dessus de la surface) ;
 *  - reflet de volume : dégradé lumière/ombre en mode « soft-light », découpé à la silhouette exacte
 *    du vêtement grâce à un masque CSS qui réutilise l'image elle-même.
 * `flat` désactive les deux effets (vignettes, exports).
 */
export function GarmentImage({ garment, className, imgClassName, flat = false }) {
  const url = useImageUrl(garment?.image_path);
  return (
    <div className={cx('relative flex items-center justify-center', className)}>
      {url ? (
        <div className={cx('relative h-full w-full', !flat && 'dr-garment')}>
          <img src={url} alt={garment?.nom || ''} draggable={false} className={cx('h-full w-full select-none object-contain', imgClassName)} />
          {!flat && <div className="dr-garment-light absolute inset-0" style={{ WebkitMaskImage: `url(${url})`, maskImage: `url(${url})` }} />}
        </div>
      ) : (
        <span className="dr-skeleton h-3/5 w-3/5 rounded-dr-lg" />
      )}
    </div>
  );
}
