// Compares a booking number and a surname. "Müller", "Muller" and "Mueller" all match. Capitals, spaces and apostrophes do not matter.
const code=s=>String(s).toUpperCase().replace(/[^A-Z0-9]/g,'')
const plain=s=>s.normalize('NFD').replace(/[^a-z]/g,'')
const spellings=s=>{const l=String(s).toLowerCase().replace(/ß/g,'ss');return [plain(l),plain(l.replace(/[äöü]/g,c=>({ä:'ae',ö:'oe',ü:'ue'})[c]))]}
export const same=(b,number,surname)=>{const mine=spellings(surname).filter(Boolean);return code(b.number)===code(number)&&spellings(b.surname).some(s=>mine.includes(s))}
