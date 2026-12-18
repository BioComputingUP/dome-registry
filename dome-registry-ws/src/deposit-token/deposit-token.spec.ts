// Needs a throwaway MongoDB: DEPOSIT_TEST_MONGO=mongodb://127.0.0.1:27099/deposit_test npx jest deposit-token
// Without it these tests are skipped. Never point it at a real Registry database:
// the test database is dropped at the start and at the end.
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import { Connection, Model, Types } from 'mongoose';
import { getConnectionToken } from '@nestjs/mongoose';
import * as request from 'supertest';
import { JwtAuthModule } from '../jwt-auth/jwt-auth.module';
import { ReviewModule } from '../review/review.module';
import { User } from '../user/user.schema';
import { UserModule } from '../user/user.module';
import { DepositTokenModule } from './deposit-token.module';
import { DepositToken } from './deposit-token.schema';
import { DepositTokenService, hashToken, MAX_LIVE } from './deposit-token.service';

const MONGO = process.env.DEPOSIT_TEST_MONGO;
const describeDb = MONGO && /deposit_test/.test(MONGO) ? describe : describe.skip;
const SECRET = 'test-secret-only-for-these-tests';

describeDb('deposition tokens (with a throwaway MongoDB)', () => {
    let app: INestApplication;
    let http: any;
    let connection: Connection;
    let tokens: DepositTokenService;
    let tokenModel: Model<DepositToken>;
    let users: Model<User>;
    let jwt: JwtService;
    let alice: any;
    let bob: any;
    let aliceLogin: string;

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [
                ConfigModule.forRoot({
                    isGlobal: true,
                    ignoreEnvFile: true,
                    load: [() => ({ auth: { jwt: { secret: SECRET, expires: '1h' } }, client: { url: 'https://registry.example.org' } })],
                }),
                EventEmitterModule.forRoot(),
                MongooseModule.forRoot(MONGO!),
                JwtAuthModule,
                UserModule,
                ReviewModule,
                DepositTokenModule,
            ],
        }).compile();
        app = moduleRef.createNestApplication();
        app.use(cookieParser());
        app.useGlobalPipes(new ValidationPipe({ transform: true, skipNullProperties: false }));
        await app.init();
        http = app.getHttpServer();
        connection = moduleRef.get(getConnectionToken());
        await connection.dropDatabase();
        await connection.syncIndexes();
        tokens = moduleRef.get(DepositTokenService);
        tokenModel = moduleRef.get(getModelToken(DepositToken.name));
        users = moduleRef.get(getModelToken(User.name));
        jwt = new JwtService({ secret: SECRET, signOptions: { expiresIn: '1h' } });
        alice = await users.create({ _id: new Types.ObjectId(), orcid: '0000-0000-0000-0001', name: 'Alice' });
        bob = await users.create({ _id: new Types.ObjectId(), orcid: '0000-0000-0000-0002', name: 'Bob' });
        aliceLogin = jwt.sign({ _id: alice._id, orcid: alice.orcid });
    });

    afterAll(async () => {
        await connection?.dropDatabase();
        await app?.close();
    });

    beforeEach(async () => {
        await tokenModel.deleteMany({});
    });

    const entry = { publication: { title: 'A test paper', authors: 'A. Person' }, dataset: { provenance: 'UniProt' } };

    it('stores only a hash of the token, never the token itself', async () => {
        const made = await tokens.create(alice, 'Copilot', 30);
        expect(made.token).toMatch(/^dome_[A-Za-z0-9_-]{43}$/);
        const row = await tokenModel.findOne({}).lean();
        expect(row!.hash).toBe(hashToken(made.token));
        expect(JSON.stringify(row)).not.toContain(made.token);
    });

    it('makes, lists and cancels a token through the API with the ORCID sign-in', async () => {
        const made = await request(http).post('/user/tokens').set('Cookie', `jwt=${aliceLogin}`)
            .send({ name: 'Copilot', days: 30 }).expect(201);
        expect(made.body.token).toMatch(/^dome_/);
        const days = (new Date(made.body.expires).getTime() - Date.now()) / 86_400_000;
        expect(Math.round(days)).toBe(30);

        const list = await request(http).get('/user/tokens').set('Authorization', `Bearer ${aliceLogin}`).expect(200);
        expect(list.body).toHaveLength(1);
        expect(list.body[0].token).toBeUndefined();

        await request(http).delete(`/user/tokens/${made.body.id}`).set('Cookie', `jwt=${aliceLogin}`).expect(204);
        const after = await request(http).get('/user/tokens').set('Cookie', `jwt=${aliceLogin}`).expect(200);
        expect(after.body).toHaveLength(0);
    });

    it('refuses token management without the ORCID sign-in, and refuses wrong lengths', async () => {
        await request(http).get('/user/tokens').expect(401);
        await request(http).post('/user/tokens').send({ name: 'x', days: 30 }).expect(401);
        await request(http).post('/user/tokens').set('Cookie', `jwt=${aliceLogin}`).send({ name: 'x', days: 365 }).expect(400);
        await request(http).post('/user/tokens').set('Cookie', `jwt=${aliceLogin}`).send({ name: '', days: 30 }).expect(400);
    });

    it('refuses token management from another website, even with the sign-in cookie', async () => {
        await request(http).post('/user/tokens').set('Cookie', `jwt=${aliceLogin}`)
            .set('Origin', 'https://evil.example').send({ name: 'x', days: 30 }).expect(403);
        await request(http).get('/user/tokens').set('Cookie', `jwt=${aliceLogin}`)
            .set('Origin', 'https://evil.example').expect(403);
        await request(http).post('/user/tokens').set('Cookie', `jwt=${aliceLogin}`)
            .set('Origin', 'https://registry.example.org').send({ name: 'x', days: 30 }).expect(201);
        expect(await tokenModel.countDocuments({})).toBe(1);
    });

    it('does not let a deposition token manage tokens', async () => {
        const made = await tokens.create(alice, 'Copilot', 30);
        await request(http).get('/user/tokens').set('Authorization', `Bearer ${made.token}`).expect(401);
        await request(http).post('/user/tokens').set('Authorization', `Bearer ${made.token}`).send({ name: 'x', days: 30 }).expect(401);
    });

    it('allows at most MAX_LIVE live tokens', async () => {
        for (let i = 0; i < MAX_LIVE; i++) await tokens.create(alice, `t${i}`, 7);
        await request(http).post('/user/tokens').set('Cookie', `jwt=${aliceLogin}`).send({ name: 'one more', days: 7 }).expect(409);
    });

    it('saves a private entry owned by the token owner', async () => {
        const made = await tokens.create(alice, 'Copilot', 30);
        const res = await request(http).post('/deposit').set('Authorization', `Bearer ${made.token}`)
            .send({ ...entry, public: true, user: bob._id }).expect(201);
        expect(res.body.public).toBe(false);
        const saved = await connection.collection('reviews').findOne({ shortid: res.body.shortid });
        expect(saved!.public).toBe(false);
        expect(String(saved!.user._id ?? saved!.user)).toBe(String(alice._id));
        expect(saved!.publication.title).toBe('A test paper');
        expect(saved!.isAiGenerated).toBe(true);
        const row = await tokenModel.findOne({ _id: made.id }).lean();
        expect(row!.lastUsed).toBeInstanceOf(Date);
    });

    it('tells a program whose token it is, and nothing more', async () => {
        const made = await tokens.create(alice, 'Copilot', 30);
        const res = await request(http).get('/deposit').set('Authorization', `Bearer ${made.token}`).expect(200);
        expect(res.body).toEqual({ name: 'Alice', orcid: alice.orcid });
        await request(http).get('/deposit').set('Cookie', `jwt=${aliceLogin}`).expect(401);
    });

    it('refuses a deposit without a token, with the ORCID sign-in, or with a made-up token', async () => {
        await request(http).post('/deposit').send(entry).expect(401);
        await request(http).post('/deposit').set('Cookie', `jwt=${aliceLogin}`).send(entry).expect(401);
        await request(http).post('/deposit').set('Authorization', `Bearer ${aliceLogin}`).send(entry).expect(401);
        await request(http).post('/deposit').set('Authorization', `Bearer dome_${'a'.repeat(43)}`).send(entry).expect(401);
    });

    it('stops a token at once when it is cancelled', async () => {
        const made = await tokens.create(alice, 'Copilot', 30);
        await request(http).post('/deposit').set('Authorization', `Bearer ${made.token}`).send(entry).expect(201);
        await tokens.revoke(alice, made.id);
        await request(http).post('/deposit').set('Authorization', `Bearer ${made.token}`).send(entry).expect(401);
    });

    it('refuses an expired token', async () => {
        const made = await tokens.create(alice, 'Copilot', 7);
        await tokenModel.updateOne({ _id: made.id }, { $set: { expires: new Date(Date.now() - 1000) } });
        await request(http).post('/deposit').set('Authorization', `Bearer ${made.token}`).send(entry).expect(401);
    });

    it("does not let one person cancel another person's token", async () => {
        const made = await tokens.create(alice, 'Copilot', 30);
        const bobLogin = jwt.sign({ _id: bob._id, orcid: bob.orcid });
        await request(http).delete(`/user/tokens/${made.id}`).set('Cookie', `jwt=${bobLogin}`).expect(404);
        await request(http).post('/deposit').set('Authorization', `Bearer ${made.token}`).send(entry).expect(201);
    });

    it('does not let a deposition token edit, publish, delete or list private entries', async () => {
        const made = await tokens.create(alice, 'Copilot', 30);
        const res = await request(http).post('/deposit').set('Authorization', `Bearer ${made.token}`).send(entry).expect(201);
        const auth = { Authorization: `Bearer ${made.token}` };
        await request(http).post('/review').set(auth).send(entry).expect(401);
        await request(http).patch(`/review/${res.body.shortid}`).set(auth)
            .send({ ...entry, shortid: res.body.shortid, uuid: res.body.uuid }).expect(401);
        await request(http).delete(`/review/${res.body.uuid}`).set(auth).expect(401);
        const publish = await request(http).patch(`/review/publish/${res.body.uuid}`).set(auth);
        expect(publish.status).toBeGreaterThanOrEqual(400);
        const saved = await connection.collection('reviews').findOne({ shortid: res.body.shortid });
        expect(saved!.public).toBe(false);
    });
});
