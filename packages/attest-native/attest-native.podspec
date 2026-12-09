require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "attest-native"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.license      = "MIT"
  s.authors      = { "attest-toolkit" => "opensource@example.com" }
  s.homepage     = "https://github.com/attest-toolkit/attest-toolkit"
  s.platforms    = { :ios => "14.0" }
  s.source       = { :git => "https://github.com/attest-toolkit/attest-toolkit.git", :tag => "#{s.version}" }
  s.source_files = ["ios/*.{h,m,mm,swift}", "ios/AttestKit/Sources/**/*.swift"]
  s.swift_version = "5.0"
  # Pulls in React-Core, codegen, ReactCommon/turbomodule and the new-architecture flags.
  install_modules_dependencies(s)
end