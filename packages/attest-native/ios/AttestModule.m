#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(Attest, NSObject)

RCT_EXTERN_METHOD(configure
                  : (NSDictionary *)options resolve
                  : (RCTPromiseResolveBlock)resolve reject
                  : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(isSupported
                  : (RCTPromiseResolveBlock)resolve reject
                  : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(attest
                  : (RCTPromiseResolveBlock)resolve reject
                  : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(signRequest
                  : (NSDictionary *)req resolve
                  : (RCTPromiseResolveBlock)resolve reject
                  : (RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(computeHashHex
                  : (NSString *)method path
                  : (NSString *)path nonce
                  : (NSString *)nonce bodyB64
                  : (NSString *)bodyB64 resolve
                  : (RCTPromiseResolveBlock)resolve reject
                  : (RCTPromiseRejectBlock)reject)

@end