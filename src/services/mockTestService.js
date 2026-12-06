import { getCatalog } from './examEngineService';

export function getAllPapers() {
  return getCatalog('mock');
}
