import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, createConnection, Schema, Types } from 'mongoose';
import { AdminService } from './admin.service';

describe('Admin vendor package details', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create({ instance: { args: ['--nounixsocket'] } });
    connection = await createConnection(mongo.getUri()).asPromise();
  }, 60000);

  afterAll(async () => {
    await connection?.close();
    await mongo?.stop();
  });

  it('returns all saved package fields and images for the owning vendor only', async () => {
    const users = connection.model('User', new Schema({
      name: String, role: String, email: String,
      contactDetails: { brandName: String },
      packages: [Schema.Types.Mixed],
    }));
    const selected = {
      _id: new Types.ObjectId(),
      packageName: 'Wedding car',
      description: 'Booked service description',
      images: ['https://example.test/car-front.jpg', 'https://example.test/car-interior.jpg'],
      durations: [{ value: 2, unit: 'HOURS', price: 50 }],
      legacyConfiguration: { maximum: 3, enabled: false },
    };
    const vendor = await users.create({
      name: 'Vendor', role: 'Vendor', email: 'private@example.test',
      contactDetails: { brandName: 'Studio' },
      packages: [{ _id: new Types.ObjectId(), packageName: 'Other package' }, selected],
    });
    const other = await users.create({ name: 'Other', role: 'Vendor' });
    const organizer = await users.create({ name: 'Organizer', role: 'Organizer', packages: [selected] });
    const service: AdminService = Object.assign(Object.create(AdminService.prototype), { userModel: users });

    expect(await service.getVendorPackage(String(vendor._id), String(selected._id))).toEqual({
      vendorName: 'Studio',
      package: selected,
    });
    await expect(service.getVendorPackage(String(other._id), String(selected._id))).rejects.toMatchObject({ status: 404 });
    await expect(service.getVendorPackage(String(organizer._id), String(selected._id))).rejects.toMatchObject({ status: 404 });
  });
});
