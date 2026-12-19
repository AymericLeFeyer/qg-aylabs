// Le personnage d'un agent en image carrée (PNG 512 × 512, fond rond de sa couleur) : photo d'un bot ou d'un sujet
// Telegram, d'un groupe, d'une story… Tout se fait dans le navigateur, à partir du dessin de la fiche.
export async function downloadAvatar(svg: SVGSVGElement, name: string, color: string, size = 512): Promise<void> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(size * 0.78));
  clone.setAttribute('height', String(size * 0.78));
  // les animations (clignement, antenne) ne servent à rien sur une image fixe
  clone.querySelectorAll('[style]').forEach((el) => (el as SVGElement).style.removeProperty('animation'));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('dessin illisible')); i.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(size * 0.35, size * 0.3, size * 0.05, size / 2, size / 2, size * 0.7);
    g.addColorStop(0, '#1e293b'); g.addColorStop(1, '#0b1220');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    ctx.globalAlpha = 0.22; ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.drawImage(img, size * 0.11, size * 0.13, size * 0.78, size * 0.78);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `avatar-${name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
  } finally { URL.revokeObjectURL(url); }
}
