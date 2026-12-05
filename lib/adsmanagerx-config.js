import {PLACEMENTS,DEFAULT_CONFIG} from '../src/adsmanagerx/config.js';
export function validateConfig(value){
 if(!value||typeof value.enabled!=='boolean'||![5,10,15,20].includes(value.pdfInterval)||!value.placements||Object.keys(value.placements).length!==PLACEMENTS.length||!PLACEMENTS.every(p=>typeof value.placements[p]==='boolean')) throw Error('Invalid configuration');
 return {enabled:value.enabled,pdfInterval:value.pdfInterval,placements:Object.fromEntries(PLACEMENTS.map(p=>[p,value.placements[p]]))};
}
export function safeConfig(value){try{return validateConfig(value)}catch{if(typeof value?.enabled==='boolean'&&[5,10,15,20].includes(value.pdfInterval)&&value.placements){return {enabled:value.enabled,pdfInterval:value.pdfInterval,placements:Object.fromEntries(PLACEMENTS.map(p=>[p,typeof value.placements[p]==='boolean'?value.placements[p]:false]))};}return DEFAULT_CONFIG}}
