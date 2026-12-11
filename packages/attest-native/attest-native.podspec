require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "attest-native"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.license      = "MIT"
  s.authors      = { "Patryk Moskal" => "" }
  s.homepage     = "https://github.com/PatrykMoskal/attest-toolkit"
  s.platforms    = { :ios => "14.0" }
  s.source       = { :git => "https://github.com/PatrykMoskal/attest-toolkit.git", :tag => "@attest-toolkit/native@#{s.version}" }
  s.source_files = ["ios/*.{h,m,mm,swift}", "ios/AttestKit/Sources/**/*.swift"]
  s.swift_version = "5.0"
  # Pulls in React-Core, codegen, ReactCommon/turbomodule and the new-architecture flags.
  install_modules_dependencies(s)
end