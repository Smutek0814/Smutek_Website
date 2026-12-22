// 后台工作台的配色契约；前台固定使用「暖白陶土」，不再从本地存储切换风格。
export const PALETTES = [
  { id: 'original', label: '暖白陶土', colors: ['#D97757', '#F0E4DB', '#FAF9F5'] },
  { id: 'ocean', label: '海盐蓝', colors: ['#598BFD', '#9AD4CB', '#35B3C9'] },
  { id: 'berry', label: '莓果雾', colors: ['#945FFA', '#F698B8', '#F7DFD9'] },
  { id: 'apricot', label: '杏光紫', colors: ['#BBADE6', '#FEC96D', '#E2ADB4'] },
  { id: 'coral', label: '珊瑚奶油', colors: ['#F0826E', '#F0B4A9', '#FEFEE1'] },
];
export const normalizePalette = (value) => PALETTES.some((p) => p.id === value) ? value : 'original';
