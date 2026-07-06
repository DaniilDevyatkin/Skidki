declare module 'yookassa' {
  class YooKassa {
    constructor(options: { shopId: string; secretKey: string });
    createPayment(params: any, idempotenceKey?: string): Promise<any>;
  }
  export = YooKassa;
}
