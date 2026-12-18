import { MongoClient } from 'mongodb';

export class MongoDataSource {
  constructor(uri, dbName, isDemo = false) {
    this.uri = uri;
    this.dbName = dbName;
    this.isDemo = isDemo;
    this.client = null;
    this.db = null;
    this.cacheKey = null;
  }

  async connect() {
    if (!this.client) {
      if (this.isDemo) {
        const { MongoClient: FakeClient } = await import('../demo/fakeMongo.js');
        this.client = new FakeClient(this.uri);
      } else {
        this.client = new MongoClient(this.uri);
      }
      await this.client.connect();
    }
    this.db = this.client.db(this.dbName);
    this.cacheKey = `mongo:${this.uri}:${this.dbName}`;
  }

  async listCollections() {
    const cols = await this.db.listCollections({}, { nameOnly: true }).toArray();
    return cols;
  }

  collection(name) {
    return this.db.collection(name);
  }
}
