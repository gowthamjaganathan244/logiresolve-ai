/**
 * logiresolve-dev: first AWS development slice (ap-southeast-2).
 *
 *   Cognito user pool (Lite tier, no self sign-up) ─┐ tokens verified in Lambda (aws-jwt-verify)
 *   API Gateway REST `logiresolve-dev-api`, stage v1 (throttled, no custom domain)
 *      GET  /health                         → lr-admin-dev
 *      GET  /shipments/{id}[/events|/cases]  → lr-shipments-dev
 *      POST /cases                          → lr-cases-dev
 *   DynamoDB `logiresolve-dev-core` (on-demand, PITR, TTL, GSI1–GSI5)
 *
 * Cost guard rails: no NAT gateways, VPC, CloudFront, WAF, KMS customer keys, provisioned
 * concurrency, Cognito Plus/Essentials features or public sign-up. Stage throttling is 10 rps.
 */
import * as path from 'node:path';
import { CfnOutput, Duration, RemovalPolicy, Stack, Tags, Validations, type StackProps } from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import type { Construct, IConstruct } from 'constructs';

/** Record a reviewed cdk-nag exception on a construct (cdk-nag v3 uses CDK's Validations API). */
const ack = (c: IConstruct, rules: { id: string; reason: string }[]) =>
  Validations.of(c).acknowledge(...rules.map((r) => ({ ...r, id: r.id.startsWith('AwsSolutions::') ? r.id : `AwsSolutions::${r.id}` })));

export interface DevStackProps extends StackProps {
  env: { account?: string; region: string };
  envName: 'dev';
  /** Allowed OAuth callback URLs for the web app client (dev: localhost only). */
  callbackUrls: string[];
  logoutUrls: string[];
}

const BACKEND = path.resolve(__dirname, '..');

export class LogiResolveDevStack extends Stack {
  readonly table: dynamodb.TableV2;
  readonly userPool: cognito.UserPool;
  readonly api: apigw.RestApi;

  constructor(scope: Construct, id: string, props: DevStackProps) {
    super(scope, id, props);
    const p = `logiresolve-${props.envName}`;
    Tags.of(this).add('Project', 'LogiResolve');
    Tags.of(this).add('Environment', props.envName);
    Tags.of(this).add('Owner', 'logiresolve-dev-team');
    Tags.of(this).add('CostCentre', 'logiresolve-dev');
    Tags.of(this).add('DataClassification', 'test-data');

    /* ---------------- DynamoDB core table ---------------- */
    const ALL = dynamodb.ProjectionType.ALL;
    const s = dynamodb.AttributeType.STRING;
    this.table = new dynamodb.TableV2(this, 'CoreTable', {
      tableName: `${p}-core`,
      partitionKey: { name: 'PK', type: s },
      sortKey: { name: 'SK', type: s },
      billing: dynamodb.Billing.onDemand(),
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      timeToLiveAttribute: 'expiresAt',
      deletionProtection: false,
      removalPolicy: RemovalPolicy.DESTROY,
      globalSecondaryIndexes: [
        { indexName: 'GSI1', partitionKey: { name: 'GSI1PK', type: s }, sortKey: { name: 'GSI1SK', type: s }, projectionType: ALL },
        { indexName: 'GSI2', partitionKey: { name: 'GSI2PK', type: s }, sortKey: { name: 'GSI2SK', type: s }, projectionType: ALL },
        { indexName: 'GSI3', partitionKey: { name: 'GSI3PK', type: s }, sortKey: { name: 'GSI3SK', type: s }, projectionType: ALL },
        { indexName: 'GSI4', partitionKey: { name: 'GSI4PK', type: s }, sortKey: { name: 'GSI4SK', type: s }, projectionType: ALL },
        { indexName: 'GSI5', partitionKey: { name: 'GSI5PK', type: s }, sortKey: { name: 'GSI5SK', type: s }, projectionType: ALL },
      ],
    });
    const tableArn = this.table.tableArn;
    const gsi1Arn = `${tableArn}/index/GSI1`;

    /* ---------------- Cognito ---------------- */
    this.userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: `${p}-users`,
      featurePlan: cognito.FeaturePlan.LITE,
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
        tempPasswordValidity: Duration.days(3),
      },
      mfa: cognito.Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      deletionProtection: false,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const groups: [string, string][] = [
      ['logiresolve-customers', 'Customer'],
      ['logiresolve-support-agents', 'Support Agent'],
      ['logiresolve-operations-leads', 'Operations Lead'],
      ['logiresolve-administrators', 'Admin'],
    ];
    groups.forEach(
      ([name, label], i) =>
        new cognito.CfnUserPoolGroup(this, `Group${i}`, {
          userPoolId: this.userPool.userPoolId,
          groupName: name,
          description: `LogiResolve role: ${label}`,
          precedence: 40 - i * 10,
        }),
    );
    const apiRead = new cognito.ResourceServerScope({ scopeName: 'read', scopeDescription: 'Read LogiResolve data' });
    const apiWrite = new cognito.ResourceServerScope({ scopeName: 'write', scopeDescription: 'Change LogiResolve data' });
    const resourceServer = this.userPool.addResourceServer('ApiResourceServer', {
      identifier: 'logiresolve-api',
      userPoolResourceServerName: `${p}-api`,
      scopes: [apiRead, apiWrite],
    });
    const domain = this.userPool.addDomain('Domain', { cognitoDomain: { domainPrefix: `${p}-auth-${this.account}` } });
    const webClient = this.userPool.addClient('WebClient', {
      userPoolClientName: `${p}-web`,
      generateSecret: false,
      authFlows: { userSrp: true },
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: Duration.minutes(60),
      idTokenValidity: Duration.minutes(60),
      refreshTokenValidity: Duration.hours(12),
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.PROFILE,
          cognito.OAuthScope.resourceServer(resourceServer, apiRead),
          cognito.OAuthScope.resourceServer(resourceServer, apiWrite),
        ],
        callbackUrls: props.callbackUrls,
        logoutUrls: props.logoutUrls,
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
    });
    // Contract tests sign in with ADMIN_USER_PASSWORD_AUTH, which only IAM-authenticated callers can use.
    const testClient = this.userPool.addClient('ContractTestClient', {
      userPoolClientName: `${p}-contract-tests`,
      generateSecret: false,
      authFlows: { adminUserPassword: true },
      preventUserExistenceErrors: true,
      accessTokenValidity: Duration.minutes(15),
      idTokenValidity: Duration.minutes(15),
      refreshTokenValidity: Duration.minutes(60),
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
    });

    /* ---------------- Lambda functions ---------------- */
    const commonEnv = {
      TABLE_NAME: this.table.tableName,
      USER_POOL_ID: this.userPool.userPoolId,
      COGNITO_CLIENT_IDS: [webClient.userPoolClientId, testClient.userPoolClientId].join(','),
      APP_ENV: props.envName,
      // Live services use the real clock (the demo clock is for demo mode only).
      NEXT_PUBLIC_DEMO_CLOCK: 'real',
      NODE_OPTIONS: '--enable-source-maps',
    };
    const fn = (id: string, name: string, entry: string, description: string, statements: iam.PolicyStatement[], memorySize = 512) => {
      const logGroup = new logs.LogGroup(this, `${id}Logs`, {
        logGroupName: `/aws/lambda/${name}`,
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: RemovalPolicy.DESTROY,
      });
      const role = new iam.Role(this, `${id}Role`, {
        roleName: `${name}-role`,
        assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
        description: `Execution role for ${name}`,
      });
      role.addToPolicy(
        new iam.PolicyStatement({
          sid: 'WriteOwnLogs',
          actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
          resources: [logGroup.logGroupArn],
        }),
      );
      statements.forEach((st) => role.addToPolicy(st));
      const f = new NodejsFunction(this, id, {
        functionName: name,
        description,
        entry: path.join(BACKEND, entry),
        handler: 'handler',
        runtime: lambda.Runtime.NODEJS_24_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize,
        timeout: Duration.seconds(10),
        role,
        logGroup,
        loggingFormat: lambda.LoggingFormat.JSON,
        applicationLogLevelV2: lambda.ApplicationLogLevel.INFO,
        systemLogLevelV2: lambda.SystemLogLevel.WARN,
        tracing: lambda.Tracing.ACTIVE,
        environment: { ...commonEnv, SERVICE_NAME: name },
        projectRoot: BACKEND,
        depsLockFilePath: path.join(BACKEND, 'package-lock.json'),
        bundling: {
          minify: true,
          sourceMap: true,
          sourcesContent: false,
          target: 'node22',
          format: OutputFormat.CJS,
          tsconfig: path.join(BACKEND, 'tsconfig.json'),
          externalModules: ['@aws-sdk/*'],
          forceDockerBundling: false,
        },
      });
      // Tracing adds xray:PutTraceSegments/PutTelemetryRecords, which have no resource-level permissions.
      ack(role.node.findChild('DefaultPolicy'), [
        {
          id: 'AwsSolutions-IAM5[Resource::*]',
          reason:
            'Only the X-Ray actions use Resource "*" (AWS does not support resource-level permissions for them). All DynamoDB and Logs statements are scoped to specific ARNs and key prefixes.',
        },
      ]);
      ack(f, [{ id: 'AwsSolutions-L1', reason: 'Node.js 24.x is the newest Lambda Node runtime available in this CDK version.' }]);
      return f;
    };
    const readShipments = new iam.PolicyStatement({
      sid: 'ReadShipmentData',
      actions: ['dynamodb:GetItem', 'dynamodb:Query'],
      resources: [tableArn, gsi1Arn],
    });
    const adminFn = fn(
      'AdminFn',
      `lr-admin-${props.envName}`,
      'services/admin.ts',
      'GET /health',
      [
        new iam.PolicyStatement({
          sid: 'HealthProbe',
          actions: ['dynamodb:GetItem'],
          resources: [tableArn],
          conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['HEALTH'] } },
        }),
      ],
      256,
    );
    const shipmentsFn = fn(
      'ShipmentsFn',
      `lr-shipments-${props.envName}`,
      'services/shipments.ts',
      'Shipment lookup, tracking events, case references',
      [readShipments],
    );
    const casesFn = fn(
      'CasesFn',
      `lr-cases-${props.envName}`,
      'services/cases.ts',
      'Create investigation (case) with idempotency and audit',
      [
        readShipments,
        new iam.PolicyStatement({
          sid: 'WriteCaseData',
          actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:ConditionCheckItem'],
          resources: [tableArn],
          conditions: {
            'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['CASE#*', 'OPENCASE#*', 'IDEM#*', 'VERIFY#*', 'COUNTER#CASE'] },
          },
        }),
      ],
    );

    /* ---------------- API Gateway ---------------- */
    const accessLogs = new logs.LogGroup(this, 'ApiAccessLogs', {
      logGroupName: `/aws/apigateway/${p}-api`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    this.api = new apigw.RestApi(this, 'Api', {
      restApiName: `${p}-api`,
      description: 'LogiResolve AI development API (first slice). Not for production traffic.',
      endpointConfiguration: { types: [apigw.EndpointType.REGIONAL] },
      cloudWatchRole: true,
      cloudWatchRoleRemovalPolicy: RemovalPolicy.RETAIN,
      deployOptions: {
        stageName: 'v1',
        throttlingRateLimit: 10,
        throttlingBurstLimit: 20,
        tracingEnabled: true,
        loggingLevel: apigw.MethodLoggingLevel.ERROR,
        dataTraceEnabled: false,
        metricsEnabled: false,
        accessLogDestination: new apigw.LogGroupLogDestination(accessLogs),
        accessLogFormat: apigw.AccessLogFormat.jsonWithStandardFields({
          caller: false,
          httpMethod: true,
          ip: true,
          protocol: true,
          requestTime: true,
          resourcePath: true,
          responseLength: true,
          status: true,
          user: false,
        }),
      },
    });
    const envelope = (code: string, message: string) => ({
      'application/json': `{"ok":false,"error":{"code":"${code}","message":"${message}","retryable":${code === 'RATE_LIMITED' || code === 'UNAVAILABLE'}},"meta":{"source":"live","simulated":false,"requestId":"$context.requestId","endpoint":"$context.httpMethod $context.path"}}`,
    });
    this.api.addGatewayResponse('NotFound', {
      type: apigw.ResponseType.MISSING_AUTHENTICATION_TOKEN,
      statusCode: '404',
      templates: envelope('NOT_FOUND', 'No such API route.'),
    });
    this.api.addGatewayResponse('Throttled', {
      type: apigw.ResponseType.THROTTLED,
      statusCode: '429',
      templates: envelope('RATE_LIMITED', 'Too many requests. Try again shortly.'),
    });
    this.api.addGatewayResponse('Default4xx', {
      type: apigw.ResponseType.DEFAULT_4XX,
      templates: envelope('VALIDATION', 'The request was rejected.'),
    });
    this.api.addGatewayResponse('Default5xx', {
      type: apigw.ResponseType.DEFAULT_5XX,
      templates: envelope('UNAVAILABLE', 'The service is unavailable. Nothing was changed.'),
    });

    const validator = new apigw.RequestValidator(this, 'BodyValidator', {
      restApi: this.api,
      requestValidatorName: `${p}-validate-body`,
      validateRequestBody: true,
      validateRequestParameters: true,
    });
    const createModel = this.api.addModel('CreateInvestigationModel', {
      modelName: 'CreateInvestigation',
      contentType: 'application/json',
      schema: {
        schema: apigw.JsonSchemaVersion.DRAFT4,
        type: apigw.JsonSchemaType.OBJECT,
        required: ['shipmentId'],
        properties: {
          shipmentId: { type: apigw.JsonSchemaType.STRING, minLength: 8, maxLength: 20 },
          type: { type: apigw.JsonSchemaType.STRING, enum: ['DELAY', 'MISSING', 'DAMAGED', 'REDELIVERY', 'ADDRESS'] },
          reason: { type: apigw.JsonSchemaType.STRING, maxLength: 300 },
          verification: {
            type: apigw.JsonSchemaType.OBJECT,
            properties: { postcode: { type: apigw.JsonSchemaType.STRING, pattern: '^\\s*\\d{4}\\s*$' } },
            required: ['postcode'],
          },
        },
      },
    });
    const integ = (f: lambda.IFunction) => new apigw.LambdaIntegration(f, { proxy: true, allowTestInvoke: false });
    const pathParam = { 'method.request.path.shipmentId': true };
    this.api.root.addResource('health').addMethod('GET', integ(adminFn));
    const shipment = this.api.root.addResource('shipments').addResource('{shipmentId}');
    shipment.addMethod('GET', integ(shipmentsFn), { requestParameters: pathParam, requestValidator: validator });
    shipment.addResource('events').addMethod('GET', integ(shipmentsFn), { requestParameters: pathParam, requestValidator: validator });
    shipment.addResource('cases').addMethod('GET', integ(shipmentsFn), { requestParameters: pathParam, requestValidator: validator });
    this.api.root
      .addResource('cases')
      .addMethod('POST', integ(casesFn), { requestValidator: validator, requestModels: { 'application/json': createModel } });

    ack(this.api, [
      {
        id: 'AwsSolutions-APIG4',
        reason:
          'Public tracking routes accept anonymous callers by design; Lambdas verify Cognito access tokens when present and enforce permissions per endpoint.',
      },
      {
        id: 'AwsSolutions-COG4',
        reason:
          'Same as APIG4: an API Gateway Cognito authorizer would reject anonymous tracking requests. Token verification happens in the Lambda (aws-jwt-verify).',
      },
      {
        id: 'AwsSolutions-APIG3',
        reason:
          'WAF is deferred for the dev slice to avoid cost; stage throttling (10 rps) applies. WAF is required before any public traffic (roadmap step 15).',
      },
      {
        id: 'AwsSolutions-APIG6',
        reason: 'Execution logging is ERROR level; full method logging is off to avoid logging request data. Access logs are on.',
      },
    ]);
    ack(this.userPool, [
      {
        id: 'AwsSolutions-COG2',
        reason: 'Dev pool: MFA optional so contract-test users can sign in; staff MFA becomes REQUIRED before production.',
      },
      { id: 'AwsSolutions-COG3', reason: 'Threat protection needs the Plus tier; not enabled in dev to avoid cost.' },
      {
        id: 'AwsSolutions-COG8',
        reason:
          'Plus feature plan is a paid tier; the dev pool uses Lite (no self sign-up, admin-created test users only). Revisit for production.',
      },
    ]);
    ack(this.api.node.findChild('CloudWatchRole'), [
      {
        id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AmazonAPIGatewayPushToCloudWatchLogs]',
        reason: 'Account-level API Gateway logging role required for access logs; AWS documents this managed policy for that purpose.',
      },
    ]);

    /* ---------------- Outputs ---------------- */
    const out = (name: string, value: string, description: string) => new CfnOutput(this, name, { value, description });
    out('Region', this.region, 'Deployment region');
    out('ApiUrl', this.api.url, 'API base URL (stage v1) → LOGIRESOLVE_API_BASE_URL');
    out('ApiId', this.api.restApiId, 'API Gateway REST API ID');
    out('TableName', this.table.tableName, 'DynamoDB core table');
    out('UserPoolId', this.userPool.userPoolId, 'Cognito user pool ID → COGNITO_USER_POOL_ID');
    out('WebClientId', webClient.userPoolClientId, 'Cognito web app client (PKCE, no secret) → COGNITO_CLIENT_ID');
    out('ContractTestClientId', testClient.userPoolClientId, 'Cognito client used only by contract tests');
    out(
      'CognitoDomain',
      `https://${domain.domainName}.auth.${this.region}.amazoncognito.com`,
      'Cognito hosted login domain → COGNITO_DOMAIN',
    );
    out('CognitoIssuer', `https://cognito-idp.${this.region}.amazonaws.com/${this.userPool.userPoolId}`, 'JWT issuer → COGNITO_ISSUER');
    out('Functions', [adminFn.functionName, shipmentsFn.functionName, casesFn.functionName].join(','), 'Lambda function names');
  }
}
