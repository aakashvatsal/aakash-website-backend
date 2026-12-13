import { Test, TestingModule } from '@nestjs/testing';
import { ProductsService } from './products.service';
import { ProductStatus, ProductType } from './schemas/product.schema';

describe('ProductsService', () => {
  let service: ProductsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ProductsService],
    })
      .useMocker(() => ({ get: jest.fn() }))
      .compile();

    service = module.get<ProductsService>(ProductsService);
  });

  it('does not turn an unmeasured product into a finished product', async () => {
    const item = {productType: ProductType.CONSUMABLE, status: ProductStatus.IN_USE, usage: {initialQuantity:0, remainingQuantity:0, remainingPercentage:0}, save:jest.fn()};
    (service as any).productModel = {find:jest.fn().mockResolvedValue([item])};
    await service.refreshAutomaticStatuses();
    expect(item.status).toBe(ProductStatus.IN_USE);
    expect(item.save).not.toHaveBeenCalled();
    (service as any).applyUsageUpdate(item,{unit:'ml'});
    expect(item.status).toBe(ProductStatus.IN_USE);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
