ui = true
disable_mlock = true

listener "tcp" {
    address = "0.0.0.0:8200"
    tls_disable = 1
}

storage "file" {
    path = "/openbao/file"
}

api_addr = "http://openbao:8200"