import { doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';

const reference = () => doc(db, 'config', 'pdfBranding');
const defaults = {
  headerHeight: 20, headerWidth: 100, headerAlign: 'left', headerTextAlign: 'left', headerOpacity: 100,
  footerHeight: 35, footerWidth: 100, footerAlign: 'center', footerTextAlign: 'center', footerOpacity: 100,
  headerEnabled: true,
  headerText: 'File from Onlibry .in',
  footerEnabled: true,
  footerText: 'Visit Onlibry .in for more educational resources, Books, Materials, Mock Tests & more!'
};

export async function readPdfBranding() {
  const snapshot = await getDocFromServer(reference());
  return { ...defaults, ...snapshot.data() };
}

export function validateBranding(settings) {
  for (const part of ['header', 'footer']) {
    for (const [key,min,max] of [['Height',4,180],['Width',5,100],['Opacity',0,100]]) {
      const value = settings[part + key];
      if (!Number.isFinite(value) || value < min || value > max)
        throw new Error(part + ' ' + key + ' must be between ' + min + ' and ' + max);
    }
  }
  for (const key of ['headerText', 'footerText']) {
    if (!/^[ -~]{0,140}$/.test(settings[key])) {
      throw new Error('Use up to 140 printable English characters for each line.');
    }
  }
}

export async function savePdfBranding(settings) {
  validateBranding(settings);
  await setDoc(reference(), settings);
}
