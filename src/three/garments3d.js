// Façade historique du moteur 3D des vêtements : l'API publique (buildGarment3D, disposeGroup,
// templateFor) est conservée pour Mannequin3D.jsx et les tests ; l'implémentation est dans
// three/garment3DEngine.js (géométrie : garmentGeometryBuilder.js, matière : fabricTextureExtractor.js).

export { buildGarment3D, disposeGroup, outfitUnderEases, templateFor } from './garment3DEngine.js';
