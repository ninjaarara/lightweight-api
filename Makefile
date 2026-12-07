CARGO ?= cargo
.PHONY: check test build fmt lint
check: fmt lint test
fmt:
	$(CARGO) fmt --manifest-path backend/Cargo.toml -- --check
lint:
	$(CARGO) clippy --manifest-path backend/Cargo.toml --all-targets -- -D warnings
test:
	$(CARGO) test --manifest-path backend/Cargo.toml
build:
	$(CARGO) build --release --manifest-path backend/Cargo.toml
