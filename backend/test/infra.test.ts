/**
 * Deployment tests: assert the synthesised CloudFormation for logiresolve-dev matches the agreed
 * design (names, region, least privilege, logging) and stays inside the dev cost guard rails.
 */
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { LogiResolveDevStack } from '../lib/dev-stack';

let t: Template;
let json: { Resources: Record<string, { Type: string; Properties?: Record<string, unknown> }> };
beforeAll(() => {
  const app = new App();
  const stack = new LogiResolveDevStack(app, 'logiresolve-dev', {
    env: { account: '123456789012', region: 'ap-southeast-2' },
    envName: 'dev',
    callbackUrls: ['http://localhost:3000/auth/callback'],
    logoutUrls: ['http://localhost:3000/'],
  });
  t = Template.fromStack(stack);
  json = t.toJSON() as typeof json;
});
const ofType = (type: string) => Object.values(json.Resources).filter((r) => r.Type === type);

describe('cost guard rails', () => {
  it('creates no high-cost or production-traffic resources', () => {
    for (const type of [
      'AWS::EC2::NatGateway',
      'AWS::EC2::VPC',
      'AWS::CloudFront::Distribution',
      'AWS::WAFv2::WebACL',
      'AWS::KMS::Key',
      'AWS::ApiGateway::DomainName',
      'AWS::ApiGateway::UsagePlan',
      'AWS::Lambda::EventSourceMapping',
      'AWS::OpenSearchServerless::Collection',
      'AWS::RDS::DBCluster',
      'AWS::ElastiCache::CacheCluster',
      'AWS::Route53::RecordSet',
    ])
      expect(ofType(type), type).toHaveLength(0);
  });
  it('uses on-demand DynamoDB and no provisioned concurrency', () => {
    t.hasResourceProperties('AWS::DynamoDB::GlobalTable', { BillingMode: 'PAY_PER_REQUEST' });
    ofType('AWS::Lambda::Function').forEach((f) => expect(f.Properties?.ReservedConcurrentExecutions).toBeUndefined());
    expect(ofType('AWS::Lambda::Version')).toHaveLength(0);
  });
  it('throttles the stage and uses the free Cognito Lite tier without self sign-up', () => {
    t.hasResourceProperties('AWS::ApiGateway::Stage', {
      StageName: 'v1',
      MethodSettings: Match.arrayWith([Match.objectLike({ ThrottlingRateLimit: 10, ThrottlingBurstLimit: 20, DataTraceEnabled: false })]),
    });
    t.hasResourceProperties('AWS::Cognito::UserPool', { UserPoolTier: 'LITE', AdminCreateUserConfig: { AllowAdminCreateUserOnly: true } });
  });
});

describe('DynamoDB core table', () => {
  it('has the agreed keys, indexes, TTL and backups', () => {
    t.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
      TableName: 'logiresolve-dev-core',
      KeySchema: [
        { AttributeName: 'PK', KeyType: 'HASH' },
        { AttributeName: 'SK', KeyType: 'RANGE' },
      ],
      TimeToLiveSpecification: { AttributeName: 'expiresAt', Enabled: true },
      Replicas: [Match.objectLike({ Region: 'ap-southeast-2', PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true } })],
    });
    const table = ofType('AWS::DynamoDB::GlobalTable')[0]!.Properties as {
      GlobalSecondaryIndexes: { IndexName: string; KeySchema: { AttributeName: string }[] }[];
    };
    expect(table.GlobalSecondaryIndexes.map((g) => g.IndexName)).toEqual(['GSI1', 'GSI2', 'GSI3', 'GSI4', 'GSI5']);
    table.GlobalSecondaryIndexes.forEach((g) =>
      expect(g.KeySchema.map((k) => k.AttributeName)).toEqual([`${g.IndexName}PK`, `${g.IndexName}SK`]),
    );
  });
});

describe('Cognito', () => {
  it('has the four role groups', () => {
    const names = ofType('AWS::Cognito::UserPoolGroup').map((g) => g.Properties?.GroupName);
    expect(names.sort()).toEqual([
      'logiresolve-administrators',
      'logiresolve-customers',
      'logiresolve-operations-leads',
      'logiresolve-support-agents',
    ]);
  });
  it('web client is public (no secret), Authorization Code only, localhost callbacks', () => {
    t.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      ClientName: 'logiresolve-dev-web',
      GenerateSecret: false,
      AllowedOAuthFlows: ['code'],
      AllowedOAuthFlowsUserPoolClient: true,
      CallbackURLs: ['http://localhost:3000/auth/callback'],
      PreventUserExistenceErrors: 'ENABLED',
    });
  });
  it('contract-test client allows only IAM-authenticated admin password auth', () => {
    t.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      ClientName: 'logiresolve-dev-contract-tests',
      GenerateSecret: false,
      ExplicitAuthFlows: ['ALLOW_ADMIN_USER_PASSWORD_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH'],
    });
  });
});

describe('API Gateway', () => {
  it('is a regional REST API named logiresolve-dev-api with access logs and tracing', () => {
    t.hasResourceProperties('AWS::ApiGateway::RestApi', { Name: 'logiresolve-dev-api', EndpointConfiguration: { Types: ['REGIONAL'] } });
    t.hasResourceProperties('AWS::ApiGateway::Stage', {
      TracingEnabled: true,
      AccessLogSetting: Match.objectLike({ DestinationArn: Match.anyValue() }),
    });
    t.hasResourceProperties('AWS::Logs::LogGroup', { LogGroupName: '/aws/apigateway/logiresolve-dev-api', RetentionInDays: 14 });
  });
  it('exposes exactly the five routes of this slice', () => {
    const methods = ofType('AWS::ApiGateway::Method')
      .map((m) => m.Properties?.HttpMethod)
      .sort();
    expect(methods).toEqual(['GET', 'GET', 'GET', 'GET', 'POST']);
    const parts = ofType('AWS::ApiGateway::Resource')
      .map((r) => r.Properties?.PathPart)
      .sort();
    expect(parts).toEqual(['cases', 'cases', 'events', 'health', 'shipments', '{shipmentId}']);
  });
  it('validates the createInvestigation body with a model', () => {
    t.hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'POST',
      RequestModels: { 'application/json': Match.anyValue() },
      RequestValidatorId: Match.anyValue(),
    });
  });
});

describe('Lambda functions', () => {
  it('are named lr-*-dev, arm64, latest Node runtime, JSON logs, tracing, 10 s timeout', () => {
    for (const name of ['lr-admin-dev', 'lr-shipments-dev', 'lr-cases-dev'])
      t.hasResourceProperties('AWS::Lambda::Function', {
        FunctionName: name,
        Runtime: 'nodejs24.x',
        Architectures: ['arm64'],
        Timeout: 10,
        TracingConfig: { Mode: 'Active' },
        LoggingConfig: Match.objectLike({ LogFormat: 'JSON', ApplicationLogLevel: 'INFO' }),
        Environment: { Variables: Match.objectLike({ TABLE_NAME: Match.anyValue(), NEXT_PUBLIC_DEMO_CLOCK: 'real' }) },
      });
  });
  it('have their own log groups with 14-day retention', () => {
    for (const name of ['lr-admin-dev', 'lr-shipments-dev', 'lr-cases-dev'])
      t.hasResourceProperties('AWS::Logs::LogGroup', { LogGroupName: `/aws/lambda/${name}`, RetentionInDays: 14 });
  });
});

describe('least-privilege IAM', () => {
  type Stmt = { Sid?: string; Action: string | string[]; Resource: unknown; Condition?: unknown };
  const policies = () =>
    ofType('AWS::IAM::Policy').map((p) => ({
      name: JSON.stringify(p.Properties?.Roles),
      stmts: (p.Properties?.PolicyDocument as { Statement: Stmt[] }).Statement,
    }));
  const actions = (s: Stmt) => (Array.isArray(s.Action) ? s.Action : [s.Action]);
  it('never grants wildcard actions or DynamoDB Scan/Delete/table administration', () => {
    for (const p of policies())
      for (const s of p.stmts)
        for (const a of actions(s)) {
          expect(a).not.toMatch(/\*/);
          expect(a).not.toMatch(/^dynamodb:(Scan|DeleteItem|BatchWriteItem|DeleteTable|UpdateTable|CreateTable)$/);
        }
  });
  it('uses Resource "*" only for X-Ray', () => {
    for (const p of policies())
      for (const s of p.stmts) if (s.Resource === '*') expect(actions(s).every((a) => a.startsWith('xray:'))).toBe(true);
  });
  it('restricts case writes to case-related key prefixes and the health probe to HEALTH', () => {
    const all = policies().flatMap((p) => p.stmts);
    const write = all.find((s) => s.Sid === 'WriteCaseData')!;
    expect(actions(write).sort()).toEqual(['dynamodb:ConditionCheckItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem']);
    expect(write.Condition).toEqual({
      'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['CASE#*', 'OPENCASE#*', 'IDEM#*', 'VERIFY#*', 'COUNTER#CASE'] },
    });
    const health = all.find((s) => s.Sid === 'HealthProbe')!;
    expect(actions(health)).toEqual(['dynamodb:GetItem']);
    expect(all.filter((s) => s.Sid === 'WriteCaseData')).toHaveLength(1); // only lr-cases can write
  });
  it('uses no AWS managed policies on function roles', () => {
    const fnRoles = ofType('AWS::IAM::Role').filter((r) => String(r.Properties?.RoleName ?? '').startsWith('lr-'));
    expect(fnRoles).toHaveLength(3);
    fnRoles.forEach((r) => expect(r.Properties?.ManagedPolicyArns).toBeUndefined());
  });
});

describe('tags', () => {
  it('tags resources for cost allocation', () => {
    for (const tag of [
      { Key: 'Project', Value: 'LogiResolve' },
      { Key: 'Environment', Value: 'dev' },
      { Key: 'DataClassification', Value: 'test-data' },
    ])
      t.hasResourceProperties('AWS::Lambda::Function', { Tags: Match.arrayWith([tag]) });
  });
});
