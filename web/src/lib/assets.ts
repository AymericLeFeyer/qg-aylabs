// L'adresse des images du décor (photo du grand chef, logo) : à la racine dans le QG ;
// le podcast (Remotion) la remplace par staticFile() avant de rendre, sinon la photo ne charge pas.
export const assets = { url: (file: string): string => `/${file}` };
