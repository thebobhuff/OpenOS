CROSS_COMPILE ?= aarch64-linux-gnu-
QEMU ?= qemu-system-aarch64
WATCH_FACE ?= meridian
WATCH_INITRAMFS ?= build/initramfs.cpio.gz
KERNEL_URL ?= https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/aarch64/netboot/vmlinuz-virt

.DEFAULT_GOAL := all
.DELETE_ON_ERROR:
.PHONY: all run run-preview check watch7 watch7-check

all: build/Image build/initramfs.cpio.gz

build:
	mkdir -p $@

build/Image: tools/unpack-kernel.py | build
	@set -eu; tmp=$$(mktemp -d build/kernel.XXXXXX); \
	trap 'rm -f "$$tmp/vmlinuz" "$$tmp/Image"; rmdir "$$tmp"' EXIT; \
	curl --fail --silent --show-error --location --retry 3 "$(KERNEL_URL)" -o "$$tmp/vmlinuz"; \
	python3 tools/unpack-kernel.py "$$tmp/vmlinuz" "$$tmp/Image"; \
	mv -f "$$tmp/Image" $@

build/init: src/init.c src/ndef.c src/ndef.h | build
	@set -eu; output=$$(mktemp build/init.XXXXXX); \
	trap 'rm -f "$$output"' EXIT; \
	$(CROSS_COMPILE)gcc -std=c11 -O2 -Wall -Wextra -Werror -static -o "$$output" $(filter %.c,$^); \
	chmod 0755 "$$output"; \
	mv -f "$$output" $@

build/initramfs.cpio.gz: build/init
	@set -eu; tmp=$$(mktemp -d build/initramfs.XXXXXX); \
	trap 'rm -f "$$tmp/init.cpio" "$$tmp/init.gz"; rmdir "$$tmp"' EXIT; \
	(cd build && printf '%s\n' init | cpio --quiet --create --format=newc) > "$$tmp/init.cpio"; \
	gzip -n -c "$$tmp/init.cpio" > "$$tmp/init.gz"; \
	mv -f "$$tmp/init.gz" $@

BOOT = $(QEMU) -machine virt -cpu cortex-a53 -m 256M -nic none \
	-display none -monitor none -serial stdio \
	-kernel build/Image -initrd "$(WATCH_INITRAMFS)"
BOOT_ARGS = console=ttyAMA0 rdinit=/init quiet

run: all
	$(BOOT) -append '$(BOOT_ARGS)'

run-preview: all
	$(BOOT) -append '$(BOOT_ARGS) -- --preview --face=$(WATCH_FACE)'

check: all
	python3 tools/check-boot.py $(BOOT) -append '$(BOOT_ARGS)'

WATCH7_RAMDISK = build/watch7/sm-l315u-initramfs.cpio.gz

watch7: $(WATCH7_RAMDISK)

$(WATCH7_RAMDISK): src/watch7-init.c Makefile | build
	mkdir -p $(@D)
	@set -eu; tmp=$$(mktemp -d "$(@D)/ramdisk.XXXXXX"); \
	trap 'rm -f "$$tmp/root/init" "$$tmp/archive.cpio" "$$tmp/archive.gz"; rmdir "$$tmp/root/dev" "$$tmp/root/sys" "$$tmp/root/proc" "$$tmp/root" "$$tmp"' EXIT; \
	mkdir -p "$$tmp/root/dev" "$$tmp/root/proc" "$$tmp/root/sys"; \
	$(CROSS_COMPILE)gcc -std=c11 -Os -Wall -Wextra -Werror -static -s -o "$$tmp/root/init" $<; \
	(cd "$$tmp/root" && printf '%s\n' init dev proc sys | cpio --quiet --owner=0:0 --create --format=newc) > "$$tmp/archive.cpio"; \
	gzip -n -c "$$tmp/archive.cpio" > "$$tmp/archive.gz"; \
	mv -f "$$tmp/archive.gz" $@

watch7-check: override WATCH_INITRAMFS = $(WATCH7_RAMDISK)
watch7-check: build/Image $(WATCH7_RAMDISK)
	python3 tools/check-boot.py --watch7 $(BOOT) -append '$(BOOT_ARGS)'
