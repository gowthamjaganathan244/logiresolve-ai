// Minimal typings for AWS's reference SRP client, used only by src/tests/unit/srp.test.ts.
declare module 'amazon-cognito-identity-js/lib/AuthenticationHelper' {
  export default class AuthenticationHelper {
    constructor(poolName: string);
    smallAValue: unknown;
    largeAValue: unknown;
    getLargeAValue(cb: (err: unknown, a: unknown) => void): void;
    getPasswordAuthenticationKey(user: string, password: string, b: unknown, salt: unknown, cb: (err: unknown, key: Buffer) => void): void;
  }
}
declare module 'amazon-cognito-identity-js/lib/BigInteger' {
  export default class BigInteger {
    constructor(value: string, radix: number);
  }
}
