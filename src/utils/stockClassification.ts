export type StockFlag='invalid'|'empty'|'over'|'full'|'low'|'safe';
export function classifyStock(stock:number|null,min:number|null,max:number|null):StockFlag{
 if(![stock,min,max].every(n=>n!==null&&Number.isSafeInteger(n)&&n>=0)||max!<min!)return 'invalid';
 if(stock===0)return 'empty';
 if(stock!>max!)return 'over';
 if(stock===max)return 'full';
 if(stock!<=min!)return 'low';
 return 'safe';
}
