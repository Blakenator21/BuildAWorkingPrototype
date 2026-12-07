import { liveSeed } from './today';
import { ALL_BAY_LOCATIONS } from './rack-data';
export type OpType='receipt'|'delivery'|'internal'|'pick';
export type TransferState='draft'|'waiting'|'ready'|'done'|'cancel';
export interface TransferLine{id:string;product:string;description:string;demand:number;qty:number;unit:string;dest?:string;held?:number;/** From the PO line, so received sticks get them. */color?:string;length?:number;system?:string}
export interface Transfer{id:string;ref:string;type:OpType;partner:string;source:string;dest:string;scheduled:string;origin:string;job:string;state:TransferState;lines:TransferLine[];responsible:string;doneAt?:string;backorderOf?:string;condition?:string;log:{at:string;who:string;text:string}[]}
export interface StockLine{part:string;description:string;location:string;job:string;onHand:number;reserved:number;unit:string;color:string}
export interface InventoryRecord{id:string;title:string;subtitle:string;status:string;fields:[string,string|number][]}

export const operationMeta:Record<OpType,{name:string;prefix:string;partner:string;source:string;dest:string}>={
  receipt:{name:'Receipts',prefix:'WH/IN',partner:'Vendor',source:'Partners/Vendors',dest:'HQ/Pit Zone'},
  delivery:{name:'Delivery orders',prefix:'WH/OUT',partner:'Destination',source:'HQ/Post-Production',dest:'Partners/Customers'},
  internal:{name:'Internal transfers',prefix:'WH/INT',partner:'Responsible',source:'HQ/Pit Zone',dest:'HQ/Stock/RACK D2 BAY 1'},
  pick:{name:'Pick components',prefix:'WH/PC',partner:'Manufacturing order',source:'HQ/Stock',dest:'HQ/Pre-Production'},
};
// Every real rack bay from Odoo (src/rack-data.ts), plus the staging spots.
export const rackBays=['HQ/Pit Zone',...ALL_BAY_LOCATIONS,'HQ/Glass Rack Zone','HQ/Stock/Break Metal Racks','HQ/QC hold'];
const line=(id:string,product:string,description:string,demand:number,qty:number,unit='sticks',dest?:string):TransferLine=>({id,product,description,demand,qty,unit,dest});
export const seedTransfers:Transfer[]=liveSeed([
  {id:'in-00912',ref:'WH/IN/00912',type:'receipt',partner:'Oldcastle BuildingEnvelope',source:'Partners/Vendors',dest:'HQ/Pit Zone',scheduled:'2026-11-24T10:30',origin:'PO-2291',job:'L01583',state:'ready',responsible:'Silvia',condition:'Received, untouched',lines:[line('912-1','WW-2660','Mullion, 2-1/2 x 6',100,60,'sticks','HQ/Pit Zone'),line('912-2','WW-122','Horizontal, 2-1/2 x 6',24,24,'sticks','HQ/Pit Zone')],log:[{at:'Nov 24, 10:30 AM',who:'Anthony',text:'Partial shipment recorded from PO-2291.'}]},
  {id:'in-00913',ref:'WH/IN/00913',type:'receipt',partner:'Kawneer',source:'Partners/Vendors',dest:'HQ/Pit Zone',scheduled:'2026-11-24T13:00',origin:'PO-2297',job:'L01610',state:'ready',responsible:'Mariano',lines:[line('913-1','451T-005','Storefront jamb',36,0),line('913-2','451T-001','Storefront head',28,0)],log:[]},
  {id:'in-00914',ref:'WH/IN/00914',type:'receipt',partner:'C.R. Laurence',source:'Partners/Vendors',dest:'HQ/Pit Zone',scheduled:'2026-11-25T08:00',origin:'PO-2301',job:'S01376',state:'waiting',responsible:'Silvia',lines:[line('914-1','SB-4','Setting blocks, 4 in.',4,0,'boxes')],log:[]},
  {id:'out-ld2',ref:'WH/OUT/00432',type:'delivery',partner:'MUSC Clemson, Patrick Square Blvd',source:'HQ/Post-Production',dest:'Partners/Customers',scheduled:'2026-11-25T07:00',origin:'Sequence 3, Truck 2',job:'L01583',state:'waiting',responsible:'Jamal Pierce',lines:[line('ld2-1','FRAMES','CW frames, sequence 3',14,0,'frames'),line('ld2-2','LOAD','Face caps and pressure plates',6,0,'bundles')],log:[]},
  {id:'out-ld5',ref:'WH/OUT/00433',type:'delivery',partner:'Wake Tech RTP Hall B',source:'HQ/Post-Production',dest:'Partners/Customers',scheduled:'2026-11-30T07:00',origin:'Sequence 2, Truck 1',job:'L01610',state:'ready',responsible:'Mariano',lines:[line('ld5-1','FRAMES','SF frames, sequence 2',8,0,'frames')],log:[]},
  {id:'int-00211',ref:'WH/INT/00211',type:'internal',partner:'Silvia',source:'HQ/Pit Zone',dest:'HQ/Stock/RACK K5 BAY 3',scheduled:'2026-11-24T11:30',origin:'WH/IN/00912',job:'L01583',state:'ready',responsible:'Silvia',lines:[line('211-1','WW-2660','Mullion, 2-1/2 x 6',55,0,'sticks','HQ/Stock/RACK K5 BAY 3'),line('211-2','WW-122','Horizontal, 2-1/2 x 6',24,0,'sticks','HQ/Stock/RACK K5 BAY 3')],log:[]},
  {id:'int-00212',ref:'WH/INT/00212',type:'internal',partner:'Silvia',source:'HQ/Pit Zone',dest:'HQ/QC hold',scheduled:'2026-11-24T11:45',origin:'WH/IN/00912',job:'L01583',state:'ready',responsible:'Silvia',lines:[line('212-1','WW-2660','Mullion, bent',5,0,'sticks','HQ/QC hold')],log:[]},
  {id:'pc-00339',ref:'WH/PC/00339',type:'pick',partner:'WH/MO/00339',source:'HQ/Stock/RACK K5 BAY 3',dest:'HQ/Pre-Production',scheduled:'2026-11-25T07:00',origin:'WH/MO/00339',job:'L01583',state:'ready',responsible:'Marcus Webb',lines:[line('339-1','WW-2660','Mullion, Clear Anodized',14,0),line('339-2','WW-122','Horizontal, Clear Anodized',8,0)],log:[]},
  {id:'pc-00338',ref:'WH/PC/00338',type:'pick',partner:'WH/MO/00338',source:'HQ/Stock/RACK E4 BAY 3',dest:'HQ/Pre-Production',scheduled:'2026-11-24T08:00',origin:'WH/MO/00338',job:'L01610',state:'done',doneAt:'2026-11-24T08:20',responsible:'Marcus Webb',lines:[line('338-1','451T-005','Storefront jamb',16,16)],log:[]},
]);
export const seedStock:StockLine[]=[
  {part:'WW-2660',description:'Mullion, 2-1/2 x 6',location:'HQ/Pit Zone',job:'L01583',onHand:60,reserved:0,unit:'sticks',color:'Class I Clear Anodized'},
  {part:'WW-122',description:'Horizontal, 2-1/2 x 6',location:'HQ/Pit Zone',job:'L01583',onHand:24,reserved:0,unit:'sticks',color:'Class I Clear Anodized'},
  {part:'WW-2660',description:'Mullion, 2-1/2 x 6',location:'HQ/Stock/RACK K5 BAY 3',job:'L01583',onHand:38,reserved:14,unit:'sticks',color:'Class I Clear Anodized'},
  {part:'WW-122',description:'Horizontal, 2-1/2 x 6',location:'HQ/Stock/RACK H4 BAY 2',job:'L01513',onHand:22,reserved:8,unit:'sticks',color:'Sunstorm Pewter'},
  {part:'451T-005',description:'Storefront jamb',location:'HQ/Stock/RACK E4 BAY 3',job:'L01610',onHand:36,reserved:16,unit:'sticks',color:'Black Anodized'},
  {part:'IGU-SB70',description:'IGU, Solarban 70, 1 in.',location:'HQ/Glass Rack Zone',job:'L01513',onHand:18,reserved:12,unit:'lites',color:'Clear / low-e'},
  {part:'SB-4',description:'Setting blocks, 4 in.',location:'HQ/Stock/Supplies cage',job:'General',onHand:6,reserved:1,unit:'boxes',color:''},
];

export const confirmations:InventoryRecord[]=liveSeed([
  {id:'oc1',title:'PO-2291',subtitle:'Oldcastle BuildingEnvelope',status:'Discrepancy',fields:[['Job','L01583'],['Sequence','3'],['Placed','Nov 12'],['Acknowledgment','Nov 13'],['Ship date','Nov 23'],['Receipt','WH/IN/00912']]},
  {id:'oc2',title:'PO-2297',subtitle:'Kawneer',status:'Verify on arrival',fields:[['Job','L01610'],['Sequence','2'],['Placed','Nov 10'],['Acknowledgment','Nov 11'],['Ship date','Nov 24'],['Receipt','WH/IN/00913']]},
  {id:'oc3',title:'PO-2284',subtitle:'Vitro Glass',status:'Verified',fields:[['Job','L01513'],['Sequence','2'],['Placed','Oct 28'],['Ship date','Nov 23'],['Lines',1]]},
  {id:'oc5',title:'PO-2304',subtitle:'Tremco Sealants',status:'Waiting on acknowledgment',fields:[['Job','L01513'],['Sequence','6'],['Placed','Nov 23'],['Lines',1]]},
]);
export const takeoffs:InventoryRecord[]=liveSeed([
  {id:'t1',title:'L01513 · Sequence 6',subtitle:'L01513 Seq 6 Takeoff.pdf',status:'New',fields:[['From','Chase'],['Received','Today 8:12 AM'],['CSV','L01513_Seq6_takeoff.csv'],['Profiles',6]]},
  {id:'t2',title:'L01583 · Sequence 4',subtitle:'L01583 Seq 4 Takeoff.pdf',status:'Imported',fields:[['From','Chase'],['Received','Nov 20'],['Manufacturing order','WH/MO/00339'],['Profiles',6]]},
  {id:'t3',title:'S01547 · Sequence 1',subtitle:'S01547 Seq 1 Takeoff.pdf',status:'Imported',fields:[['From','Chase'],['Received','Nov 19'],['Manufacturing order','WH/MO/00337'],['Profiles',2]]},
]);
export const inspectionSeed:InventoryRecord[]=liveSeed([
  {id:'i1',title:'INS-0142',subtitle:'Receipt · WH/IN/00912',status:'Partial',fields:[['Job','L01583'],['Inspector','Silvia'],['Inspected','84 sticks'],['Passed','79'],['Held','5'],['Photos',4]]},
  {id:'i2',title:'INS-0141',subtitle:'Glass (visual) · WH/IN/00910',status:'Pass',fields:[['Job','L01513'],['Inspector','Mariano'],['Inspected','18 lites'],['Passed','18'],['Held','0'],['Photos',6]]},
  {id:'i3',title:'INS-0140',subtitle:'Receipt · WH/IN/00908',status:'Pass',fields:[['Job','L01583'],['Inspector','Silvia'],['Inspected','1 crate'],['Held','0'],['Photos',2]]},
]);
export const jobTracking:InventoryRecord[]=[
  {id:'jt1',title:'L01583 · MUSC Clemson',subtitle:'Class I Clear Anodized',status:'Active',fields:[['WW-2660 on hand',98],['WW-2660 reserved',14],['WW-122 on hand',24],['Still to receive',40]]},
  {id:'jt2',title:'L01513 · ODU Health Sciences',subtitle:'Sunstorm Pewter',status:'Active',fields:[['WW-122 on hand',22],['IGU-SB70 on hand',18],['Reserved',20],['Still to receive',20]]},
  {id:'jt3',title:'L01610 · Wake Tech RTP',subtitle:'Black Anodized',status:'Active',fields:[['451T-005 on hand',36],['Reserved',16],['Still to receive',64],['Sequence','2']]},
];
export const dropSeed:InventoryRecord[]=liveSeed([
  {id:'d1',title:'DRP-3120 · WW-2660',subtitle:'92 1/2 in. · Class I Clear Anodized',status:'Reserved',fields:[['Location','HQ/Drops/Remnant Rack'],['Source MO','WH/MO/00334'],['Job','L01583'],['Reserved for','WH/MO/00338']]},
  {id:'d2',title:'DRP-3121 · WW-122',subtitle:'74 in. · Sunstorm Pewter',status:'Available',fields:[['Location','HQ/Drops/Remnant Rack'],['Source MO','WH/MO/00331'],['Job','L01513'],['Cut','Nov 20']]},
  {id:'d3',title:'DRP-3122 · 451T-005',subtitle:'46 1/4 in. · Black Anodized',status:'Available',fields:[['Location','HQ/Drops/Remnant Rack'],['Source MO','WH/MO/00338'],['Job','L01610'],['Cut','Nov 22']]},
]);
export const supplySeed:InventoryRecord[]=[
  {id:'s1',title:'Saw blade, 18 in carbide (Rhino)',subtitle:'Cutting cage',status:'Low stock',fields:[['On hand',2],['Minimum',3],['Unit','ea'],['Vendor','Fastenal'],['Used in 30 days',3]]},
  {id:'s2',title:'End mill bits, 1/4 in.',subtitle:'Cutting cage',status:'Out of stock',fields:[['On hand',0],['Minimum',4],['Unit','ea'],['Vendor','Fastenal'],['Used in 30 days',6]]},
  {id:'s6',title:'Dow 795 silicone, black',subtitle:'Sealant cabinet',status:'In stock',fields:[['On hand',48],['Minimum',24],['Unit','tube'],['Vendor','Tremco Sealants'],['Used in 30 days',60]]},
  {id:'s16',title:'Stretch wrap, 18 in.',subtitle:'Loading bay',status:'Low stock',fields:[['On hand',6],['Minimum',8],['Unit','roll'],['Vendor','Uline'],['Used in 30 days',9]]},
];
export const loadSeed:InventoryRecord[]=liveSeed([
  {id:'ld2',title:'WH/OUT/00432',subtitle:'MUSC Clemson · Sequence 3',status:'Planning',fields:[['Date','Nov 25'],['Window','8 AM to 2 PM'],['Truck','Truck 2, 48 ft flatbed'],['Driver','Jamal Pierce'],['Frames','0 / 14 loaded']]},
  {id:'ld5',title:'WH/OUT/00433',subtitle:'Wake Tech RTP · Sequence 2',status:'Planning',fields:[['Date','Nov 30'],['Window','7 AM to 12 PM'],['Truck','Truck 1, 26 ft box'],['Driver','Mariano'],['Frames','0 / 8 loaded']]},
  {id:'ld3',title:'WH/OUT/00429',subtitle:'Atrium Pineville · Sequence 9',status:'Delivered',fields:[['Date','Nov 20'],['Truck','Carolina Freight'],['Driver','Carolina Freight'],['Frames','5 / 5 loaded']]},
]);
export const locationSeed:InventoryRecord[]=liveSeed([
  {id:'K5-3',title:'Rack K5 · Bay 3',subtitle:'Job lot L01583',status:'72% full',fields:[['Location','HQ/Stock/RACK K5 BAY 3'],['Items',38],['Primary profile','WW-2660'],['Last count','Nov 22']]},
  {id:'E4-3',title:'Rack E4 · Bay 3',subtitle:'Job lot L01610',status:'58% full',fields:[['Location','HQ/Stock/RACK E4 BAY 3'],['Items',36],['Primary profile','451T-005'],['Last count','Nov 21']]},
  {id:'QC',title:'QC hold',subtitle:'Restricted material',status:'3 items',fields:[['Location','HQ/QC hold'],['Use','On hold until QC passes'],['Jobs','L01583'],['Last count','Today']]},
  {id:'PIT',title:'Pit Zone',subtitle:'Just received',status:'9 items',fields:[['Location','HQ/Pit Zone'],['Use','Not inspected yet'],['Jobs','L01583'],['Last count','Today']]},
]);
export const productSeed:InventoryRecord[]=[
  {id:'WW-2660',title:'WW-2660',subtitle:'Mullion, 2-1/2 x 6',status:'Curtain wall',fields:[['Vendor','Oldcastle BuildingEnvelope'],['Unit','stick'],['Stock length','24 ft'],['Weight','2.31 lb/ft'],['Tracked','By job lot']]},
  {id:'WW-122',title:'WW-122',subtitle:'Horizontal, 2-1/2 x 6',status:'Curtain wall',fields:[['Vendor','Oldcastle BuildingEnvelope'],['Unit','stick'],['Stock length','24 ft'],['Weight','1.92 lb/ft'],['Tracked','By job lot']]},
  {id:'451T-005',title:'451T-005',subtitle:'Jamb, 2 x 4-1/2',status:'Storefront',fields:[['Vendor','Kawneer'],['Unit','stick'],['Stock length','24 ft'],['Weight','1.71 lb/ft'],['Tracked','By job lot']]},
  {id:'IGU-SB70',title:'IGU-SB70',subtitle:'IGU, Solarban 70, 1 in.',status:'Glass',fields:[['Vendor','Vitro Glass'],['Unit','lite'],['Finish','Clear / low-e'],['Tracked','By job lot']]},
  {id:'795-BLK',title:'795-BLK',subtitle:'Dow 795 silicone, black',status:'Sealants & accessories',fields:[['Vendor','Tremco Sealants'],['Unit','tube'],['Tracked','General stock']]},
];
