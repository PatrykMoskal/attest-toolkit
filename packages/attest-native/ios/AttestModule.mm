#import <React/RCTBridgeModule.h>
#import <RNAttestSpec/RNAttestSpec.h>

#if __has_include("attest_native-Swift.h")
#import "attest_native-Swift.h"
#else
#import <attest_native/attest_native-Swift.h>
#endif

// ObjC++ shim: conforms to the codegen protocol and forwards to the Swift implementation.
@interface Attest : NSObject <NativeAttestSpec>
@end

@implementation Attest {
  AttestImpl *_impl;
}

RCT_EXPORT_MODULE(Attest)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  if (self = [super init]) {
    _impl = [AttestImpl new];
  }
  return self;
}

- (void)configure:(JS::NativeAttest::ConfigureOptions &)options
          resolve:(RCTPromiseResolveBlock)resolve
           reject:(RCTPromiseRejectBlock)reject
{
  NSMutableDictionary *dict = [NSMutableDictionary new];
  if (options.baseUrl() != nil) {
    dict[@"baseUrl"] = options.baseUrl();
  }
  if (options.mode() != nil) {
    dict[@"mode"] = options.mode();
  }
  if (options.androidCloudProjectNumber() != nil) {
    dict[@"androidCloudProjectNumber"] = options.androidCloudProjectNumber();
  }
  [_impl configure:dict resolve:resolve reject:reject];
}

- (void)isSupported:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [_impl isSupported:resolve reject:reject];
}

- (void)attest:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [_impl attest:resolve reject:reject];
}

- (void)resetKey:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [_impl resetKey:resolve reject:reject];
}

- (void)signRequest:(JS::NativeAttest::SignRequestInput &)req
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  NSMutableDictionary *dict = [NSMutableDictionary new];
  if (req.method() != nil) {
    dict[@"method"] = req.method();
  }
  if (req.path() != nil) {
    dict[@"path"] = req.path();
  }
  if (req.body() != nil) {
    dict[@"body"] = req.body();
  }
  [_impl signRequest:dict resolve:resolve reject:reject];
}

- (void)computeHashHexForTest:(NSString *)method
                         path:(NSString *)path
                        nonce:(NSString *)nonce
                         body:(NSString *)body
                      resolve:(RCTPromiseResolveBlock)resolve
                       reject:(RCTPromiseRejectBlock)reject
{
  [_impl computeHashHexForTest:method path:path nonce:nonce body:body resolve:resolve reject:reject];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeAttestSpecJSI>(params);
}

@end
