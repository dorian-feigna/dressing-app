import { useImageUrl } from '../data/DressingStore.jsx';
import { cx } from './ui.jsx';

/** Image détourée d'un vêtement, centrée sur fond blanc (le fond est fourni par le parent). */
export function GarmentImage({ garment, className, imgClassName, draggable = false }) {
  const url = useImageUrl(garment?.image_path);
  return (
    <div className={cx('flex items-center justify-center', className)}>
      {url ? (
        <img src={url} alt={garment?.nom || ''} draggable={draggable} className={cx('max-h-full max-w-full object-contain', imgClassName)} />
      ) : (
        <span className="h-1/2 w-1/2 rounded-full opacity-20" style={{ background: garment?.code_hex || '#ddd' }} />
      )}
    </div>
  );
}
