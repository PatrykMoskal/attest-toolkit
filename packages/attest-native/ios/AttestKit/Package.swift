// swift-tools-version:5.9
import PackageDescription

let package = Package(
  name: "AttestKit",
  platforms: [.iOS(.v14), .macOS(.v12)],
  products: [.library(name: "AttestKit", targets: ["AttestKit"])],
  targets: [
    .target(name: "AttestKit"),
    .testTarget(name: "AttestKitTests", dependencies: ["AttestKit"]),
  ]
)
