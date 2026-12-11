import { finiteNumber, portfolioTotals, wealthSymbol, WealthService } from './wealth.service';

describe('Wealth Studio safety and calculations', () => {
  const holding = { symbol: 'TEST', isin: 'TEST-ISIN', quantity: 10, averagePrice: 100, cost: 1000, lastPrice: 120, priceExchange: 'NSE', value: 1200 };
  it('normalizes symbols and rejects invalid input', () => {
    expect(wealthSymbol(' tcs ')).toBe('TCS');
    expect(() => wealthSymbol('TCS?token=abc')).toThrow();
    expect(() => wealthSymbol(null)).toThrow();
  });
  it('does not coerce missing or malformed numbers to zero', () => {
    expect(finiteNumber(null)).toBeNull();
    expect(finiteNumber('100')).toBeNull();
    expect(finiteNumber(Infinity)).toBeNull();
    expect(finiteNumber(-1)).toBeNull();
  });
  it('calculates costs, value, gain and concentration', () => {
    expect(portfolioTotals([holding])).toEqual({cost:1000,value:1200,gain:200,returnPercent:20,unpriced:0,concentration:[{symbol:'TEST',percent:100}]});
  });
  it('withholds total valuation if any price is missing', () => {
    expect(portfolioTotals([holding,{...holding,symbol:'OTHER',value:null,lastPrice:null}])).toMatchObject({cost:2000,value:null,gain:null,returnPercent:null,unpriced:1,concentration:[]});
  });
  it('handles an empty portfolio without dividing by zero', () => {
    expect(portfolioTotals([])).toMatchObject({cost:0,value:0,gain:0,returnPercent:null});
  });
  it('deduplicates watchlist and caps input', async () => {
    const updateOne = jest.fn().mockResolvedValue({});
    const service = new WealthService({} as never, {} as never, {updateOne} as never);
    await expect(service.saveWatchlist(['tcs','TCS','INFY'])).resolves.toEqual({symbols:['TCS','INFY']});
    await expect(service.saveWatchlist(Array(21).fill('TCS'))).rejects.toThrow();
    expect(updateOne).toHaveBeenCalledTimes(1);
  });
});

describe('Wealth instrument master', () => {
  it('keeps NSE cash equities and supports quoted names', () => {
    const csv = 'exchange,segment,series,trading_symbol,isin,name\nNSE,CASH,EQ,INFY,INE009A01021,"Infosys, Limited"\nBSE,CASH,EQ,INFY,INE009A01021,Infosys\nNSE,FNO,EQ,INFY,INE009A01021,Infosys\nNSE,CASH,EQ,NIFTY,,Nifty';
    expect(require('./wealth.service').parseNseInstruments(csv)).toEqual([{symbol:'INFY',isin:'INE009A01021',name:'Infosys, Limited'}]);
  });
  it('rejects malformed instrument master', () => {
    expect(() => require('./wealth.service').parseNseInstruments('a,b\n1,2')).toThrow();
  });
});
